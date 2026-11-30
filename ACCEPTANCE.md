# Living Paper acceptance record

## One-Minute Battery Trader

On 20 November 2026 the author, challenger and verifier exchanged ordinary `.lpaper.json` files between isolated browser contexts on one Windows computer. The verifier started with an empty library, received only the signed challenge, and explicitly ran the calculation before a local verification appeared. All bylines in this run are fictional display names. Each built-in market is a constructed three-hour teaching example.

| Check | Result | Evidence |
| --- | --- | --- |
| Game, custom market, file handoff, disagreement and reuse on a traffic paper | 20/20 in Chrome 157.0.8103.79 and 20/20 in Edge 157.0.4341.60 | [Chrome results](acceptance/trader-chrome/results.json) · [Edge results](acceptance/trader-msedge/results.json) |
| Node suite, including 22 tests for battery settlement and reusable scenario publication | 148/148 passed | [Test output](acceptance/trader-tests.txt) |
| Existing author, reader, independent verifier and second-author workflow | 204/204 passed in Chrome, zero page errors | [Browser checks](acceptance/browser-checks-trader-relay.md) |

In *Opening bell*, Forecast A sold at $80 and earned $30. Forecast B sold at $40 and lost $10, despite having a smaller mean absolute error (19.33 against 20 dollars per MWh). In *Late rally*, the signed choice of B sold at $90 and earned $40. The independent browser matched that $40, checked the alternate forecast's $8 loss, and could export its own verification. The [challenge file](acceptance/trader-chrome/late-rally-challenge.lpaper.json) is the exact input used by the fresh verifier. [Opening trade](acceptance/trader-chrome/opening-settlement.png) · [Verification receipt](acceptance/trader-chrome/trader-verified.png)

The checks also exercised a reader-entered negative purchase price and a forecast tie, which settled in hour 2 for a $17 profit. A damaged package was refused. A well-formed file recording $41 for the $40 trade opened and produced a visible mismatch. In a 390 px viewport a keyboard-only reader completed a round with reduced motion and no horizontal overflow. Both runs recorded zero model calls and zero external requests.

A second adapter used the same choice controls, byline form and verification receipt on the existing traffic paper. The fresh reader imported it through the ordinary library. With 2,000 cars, the recorded and recomputed travel times were both 40 minutes. The print-room tests cover a further change of inputs, units and formulas. The browser results cover isolated software environments on one computer. Timing with first-time readers and handoff between two physical devices remain unmeasured.

## Several papers, one machine

On 18 November 2026 four real papers from the owner's folder were joined into the first paper machine,
`forecast-battery`, and several PDFs at once became a shelf. Everything below ran on one Windows machine in
Chrome 157 and Edge 157. No model was asked during any of it; the suite records every request to the drafting
routes and found none.

| Check | Chrome 157 | Edge 157 | Evidence |
| --- | ---: | ---: | --- |
| Paper machine and shelf: play with no PDF, guess, pull out and put back, knobs, which knob matters, same name, same file twice, eleven files, the four real PDFs with every quote highlighted, a phone-sized screen, no model asked | 8/8 | 8/8 | [Chrome](acceptance/machine-chrome/results.json) and [Edge](acceptance/machine-msedge/results.json) |
| PDF to living version, now with three kept papers (Miseta added) | 11/11 | 11/11 | [Chrome](acceptance/enliven-chrome/results.json) and [Edge](acceptance/enliven-msedge/results.json) |
| Instant read of unfamiliar PDFs (rerun on this build) | 14/14 | not rerun | [Chrome](acceptance/stories-chrome/results.json) |
| PDF authoring, quote check, tour, publication and independent import (rerun) | 22/22 | not rerun | [Chrome](acceptance/paper-chrome/results.json) |
| Author, challenger, independent re-run, second author from blank (rerun) | 204/204 | 204/204 | [Chrome](acceptance/browser-checks-machine.md) and [Edge](acceptance/browser-checks-machine-edge.md) |

The Node suite passed all 126 tests ([output](acceptance/machine-tests.txt)), 12 of them new for machines: the
kept machine passes its check and reproduces its numbers, pulling each paper out leaves exactly the right
steps unknown, the knobs and the ranking of knobs, the page each step points to, the quote lookup, twelve kinds
of broken machine refused with a reason, and the server route (including a path outside its folder).

**The new living version.** Miseta, Fodor and Vathy-Fogarassy (2022), *Energy trading strategy for
storage-based renewable power plants*, Energy 250 (CC BY), was drafted by Claude Code as the coding agent and
added to `papers/living/`. The app's own check against the PDF: 5 of 5 quotes on their pages; the baseline, 2
checkpoints and 3 claims reproduce. Two readings are the work author's and are stated as assumptions: "EUR/1000"
read as thousandths of a euro, and the daily profits of the 3 kW system worked out from three printed values.
It also plays on its own (guess, picture, sweep, taken over) in the enliven suite.

**The machine.** It asks two questions.

| Question | Chain | Answer at the baseline |
| --- | --- | --- |
| If a forecast has about 3% less error, will the battery earn about 3% more? | Kapoor: the best model cuts the error by 3.18% (Table 5) → Miseta: forecast errors cost 4.37% of the profit with real prices (p. 11) → assumption: lost profit shrinks in step with the error | 0.15% more: "Far less: under 1% more" |
| Trading on day-ahead prices, does the battery earn back what storing each kWh costs? | Miseta: trading adds 0.97 euro cents per kWh of battery a day (p. 11) → assumption: one full charge a day → Jülch: lithium-ion storage costs at least 23 euro cents per kWh delivered (p. 8) → assumption: the two costs can stand side by side | 4.2% of its cost: "No, not even a tenth"; with pumped hydro 19.3% |

Ghiassi-Farrokhfal et al. (2015) hangs under the second answer as a quoted second opinion: an optimizer puts
96 to 99% of a solar farm's budget into panels (p. 8), and gives storage more as penalties rise (p. 7). The 7
quotes the machine carries itself were found on the pages they name in the four real PDFs, by the app in the
browser and by a separate script. Pulling Kapoor out leaves the first answer unknown and the second unchanged;
pulling Jülch does the opposite; putting a paper back restores every number exactly.
[Machine and shelf results](acceptance/machine-chrome/results.json).

**Not verified.** The machine was written by hand by Claude Code; nothing yet drafts a machine for a new set of
papers, so a shelf of papers that no kept machine joins only lists them. Its three joints are assumptions of the
machine, stated on screen, and the conclusion holds only under them: the forecast study is from New Zealand, the
trading study from Hungary, the cost study is for 100 MW systems in 2016. No author or domain expert has reviewed
the machine or the Miseta draft. Whether a first-time reader can say what each paper added was not tested with
people. Real phones were not used.

## From any PDF to a living version

On 17 November 2026 three real journal papers went from a dropped PDF to a played living version on one
Windows machine: two through the coding-agent inbox in Chrome 157 and Edge 157, and one drafted live in a single
click by Claude Code. All three came from the owner's own folder of references and had not been seen by the
application before.

| Check | Chrome 157 | Edge 157 | Evidence |
| --- | ---: | ---: | --- |
| PDF to living version through each drafting route, two real papers, a phone-sized screen | 10/10 | 10/10 | [Chrome](acceptance/enliven-chrome/results.json) and [Edge](acceptance/enliven-msedge/results.json) |
| Instant read of unfamiliar PDFs (earlier suite, rerun on this build) | 14/14 | 14/14 | [Chrome](acceptance/stories-chrome/results.json) and [Edge](acceptance/stories-msedge/results.json) |
| PDF authoring, quote check, tour, publication and independent import (rerun) | 22/22 | 22/22 | [Chrome](acceptance/paper-chrome/results.json) and [Edge](acceptance/paper-msedge/results.json) |
| Author, challenger, independent re-run, second author from blank (rerun) | 204/204 | 204/204 | [Chrome](acceptance/browser-checks-show.md) and [Edge](acceptance/browser-checks-show-edge.md) |

The Node suite passed all 114 tests ([output](acceptance/show-tests.txt)), including the pictures, the automatic draft check, the inbox, the
Claude Code route through a stand-in program and the repair round through the API stand-in.

**The two papers.** Claude Code acted as the coding agent: it read the text of each PDF and wrote a draft
into `papers/living/`. The browser then checked each draft against the PDF it was opened with.

| Paper | Living version | Quotes found on their pages | Registered numbers | Show |
| --- | --- | ---: | --- | --- |
| Jülch (2016), levelized cost of storage, Applied Energy 183 | Six storage technologies as named groups; cost ranges from Section 5.1; a race, bars that follow the chosen technology, a balance for lithium-ion today against 2030, a gauge | 5 of 5 | 18 of 18 values (baseline, 5 checkpoints, 2 claims) | 10 scenes: guessed, a 6-step sweep, taken over |
| Kapoor and Wichitaksorn (2023), New Zealand electricity price forecasting, Applied Energy 347 | Six forecasting models as named groups; MASE and sMAPE from Table 5; a race against the LEAR benchmark, bars, the steps of the test | 4 of 4 | 12 of 12 values (baseline, 4 checkpoints, 1 claim) | 10 scenes: guessed, a 6-step sweep, taken over |

In both shows the right guess set off confetti on the stage, the picture of each scene drew the numbers of
that run, the sweep stepped through every named group, and **Take the controls** handed the conditions of the
moment to the lab. Moving a slider there recomputed the numbers at once.
[Interactive reading results](acceptance/enliven-chrome/results.json).

**The routes.** The inbox route ran for real: the browser wrote the PDF, its page texts, the kit and the request
into the inbox, the test wrote the agent's draft file, and the page carried on by itself. The Claude Code
route ran against a stand-in program that answers like `claude -p --output-format json`; the test confirmed
that the paper goes on standard input only and never on the command line, and that a signed-out program gets
one clear sentence. The API route and its repair round ran against the local API stand-in.

**A live one-click draft.** After the owner signed in to Claude Code (Pro subscription), a third paper from
the same folder, never drafted before, went through the real application with no stand-in: Ghiassi-Farrokhfal,
Kazhamiaka, Rosenberg and Keshav (2015), *Optimal Design of Solar PV Farms With Storage*, IEEE Transactions on
Sustainable Energy 6(4), 8 pages. The card offered **Bring it to life**; one click later the show opened.

| Measure | Result |
| --- | --- |
| Time from the click to the show | 63 seconds |
| Model (chosen by Claude Code) | `claude-sonnet-5-5` |
| Repair rounds needed | 0 |
| Fit chosen by the model | model: the panel-value decay formula (Eq. 24) and the budget split (Eq. 22) |
| Quotes found on the pages they name | 4 of 4 (both page scenes highlighted on the real page) |
| Registered numbers | reproduce on this computer; the paper's "about 14 percent after 10 years" is computed as 13.93 percent |
| Show | 8 scenes played; the guess, a sweep of the battery lifetime from 1 to 20 years, a claim, the hand-over |
| Browser errors | none |

The model said plainly in its notes that the paper's main results come from an optimisation over an irradiance
trace shown only in figures, so it built the living version around the closed-form relations instead, and
that its baseline budget share (0.97) is its own choice inside the printed 96 to 99 percent range. Those notes
are what an author reviews before publishing. The original paper and draft-session captures are retained locally.

**Not verified.** The API route was not used live (no API key on this machine). One live draft is one data
point: how often a model drafts a good living version across kinds of papers (pure theory, qualitative studies,
scans without text) is not measured. The two kept drafts and the live draft have not been reviewed by the
papers' authors or by a domain expert. Spoken narration, real phones and human enjoyment were not tested.

## Reading a previously unseen PDF

On 17 November 2026 the reader opened previously unseen PDFs directly from the library, played scenes
built from their contents and linked them back to the original pages. Both installed browsers ran on
the same Windows machine.

| Check | Chrome 157 | Edge 157 | Evidence |
| --- | ---: | ---: | --- |
| General PDF stories, including newly printed PDFs with different coefficients and a qualitative paper with the same filename | 14/14 | 14/14 | [Chrome](acceptance/stories-chrome/results.json) and [Edge](acceptance/stories-msedge/results.json) |
| PDF intake, quote checking, playback, publication and independent import, including an image-only scan | 22/22 | 22/22 | [Chrome](acceptance/paper-chrome/results.json) and [Edge](acceptance/paper-msedge/results.json) |
| Published traffic experiment, reader challenge, third-person re-run and a second author starting from blank | 204/204 | 204/204 | [Chrome](acceptance/browser-checks-story-chrome.md) and [Edge](acceptance/browser-checks-story-edge.md) |

The Node suite passed all 94 tests with zero failures, skips or cancellations. It includes the traffic
equilibrium calculation across all 40 allowed traffic volumes, the three required processor speedups,
the two indexed works and regressions for missing text layers and incomplete formulas.
[Full numeric and unit output](acceptance/story-tests.txt).

- The original [two-page ball note](samples/bounce-note.pdf) used the same import path as the unfamiliar
  files. At a release height of 75 cm the browser computed a rebound of 48 cm and showed the printed
  value of 48. A reader published this extracted equation through the studio. An empty browser context
  received only the export, recomputed its 16 cm baseline and checked the other rows.
  [Exported experiment](acceptance/stories-chrome/bounce-experiment.lpaper.json).
- Each browser generated a new equation and an independently printed table with one intentionally
  discordant observation. In Chrome, `E = 3 × z + 9` gave 27 at `z = 6` beside the printed 30.
  In Edge, `E = 2 × z + 7` gave 19 beside the printed 22. Both authoring checks flagged the difference.
  A separate cooling paper moved the visual marker left from −2.5 °C to −7.5 °C.
- An interview paper produced a fill-in-the-word game. A correct answer opened the highlighted finding
  on page 3. The term map followed occurrences across the three pages. A Chinese-language source also
  produced a navigable term map. The narrow layout used a 390-pixel browser viewport.
  [Reading-game results](acceptance/stories-chrome/results.json).
- A reading copy of the local 19-page textbook chapter contained the original pages plus a trailing PDF
  comment that changed its fingerprint. The general reader located a passage on equilibrium from the
  original text layer. Selecting the unmodified source separately opened the curated traffic experiment.
  The image-only fixture displayed its actual blue pixels and allowed the animated page scan to be
  interrupted and moved by hand.

The two story suites recorded zero external requests, AI drafting calls or browser errors. The new papers
with known answers are controlled fixtures. The textbook exercise used one real chapter. These runs do
not establish a cross-discipline recognition rate, human enjoyment, spoken-audio quality or commercial
uptake. Scan-only files currently support visual exploration. Reproduction steps are in the [startup guide](README.md).

## Earlier PDF authoring release

These runs finished on 17 November 2026 in New Zealand. The result files use UTC. The current
[traffic work](samples/add-a-road-to-the-city-who-gets-home.gen1.6c8d2666.lpaper.json) and
[processor work](samples/give-a-program-eight-cores-is-it-eight.gen1.e1c2b393.lpaper.json)
were issued from the authoring interface during the [release run](acceptance/browser-checks-paper-release.md).

| Release check | Actual result | Evidence |
| --- | --- | --- |
| Full Node suite, including scientific checks, PDF text, drafting route and the two shipped files | 81 passed, 0 failed, skipped or cancelled | [Test output](acceptance/paper-tests.txt) |
| Author, challenger, independent recipient and second author starting from a blank form | 204/204 in Chrome and 204/204 in Edge, with zero page errors | [Chrome relay](acceptance/browser-checks-paper-final.md) and [Edge relay](acceptance/browser-checks-paper-edge.md) |
| PDF intake, source matching, playback, edit, issue, export and independent import | 22/22 in Chrome and 22/22 in Edge, with zero browser errors or external requests observed in the PDF suite | [Chrome results](acceptance/paper-chrome/results.json) and [Edge results](acceptance/paper-msedge/results.json) |

**The issued versions.** Alice issued the traffic model as `lpv-6c8d26660162ec7e`. At 4,000 cars the original and
new networks took 65 and 80 minutes. Bob changed traffic to 2,000 and signed a finding at 55 and 40 minutes
(`lpv-38a95e7bf3d3e186`). Carol imported Bob's file in an empty profile, reproduced it, and published
the 3,000-car tie at 60 and 60 minutes (`lpv-202c61dd31f62d35`). Another empty profile recovered all three
bylines. Dave independently entered the Amdahl work from blank and issued `lpv-e1c2b3934bd15cb5`.
The three speedups were 8, 16/7 and 32/11 within an absolute tolerance of 1e-9.
The [exported generations and failure cases](acceptance/artifacts-paper-release/) accompany the release.

**What happened with real files.**

- The 19-page traffic chapter opened its published nine-scene tour when dropped on the library. Four of four
  cited excerpts matched its text. The guided pages were PDF pages 2 and 4, printed pages 230 and 232.
  The census of possible route choices and the mathematical model run independently in the unit suite.
- A fresh author dropped the [two-page note](e2e/fixtures/mini-paper.pdf) and played its local page tour
  before making any model request. An [imported draft](e2e/fixtures/mini-paper.draft.json) with an altered
  citation triggered separate wrong-page and missing-text results. Correcting the wording invalidated the
  previous check. The corrected version matched all five excerpts. Changing a sign, decimal point, inequality
  or percent unit also failed the corresponding literal-match test.
- The author played and paused the eight-scene experiment and took over mid-animation at 12 processors and
  a serial fraction of 0.25. The tour and the editable experiment both computed 3.2. A recipient imported
  only the work, then selected a same-name PDF with different bytes and finally the matching edition.
  Only the matching copy restored the source highlight. The recipient independently computed 32/11
  (2.909090909090909) against the note's printed 2.909 within its 0.0005 tolerance.
- An image-only PDF rendered the expected blue center pixel (RGB 20, 100, 200) and supplied a page caption.
  The 412-pixel-wide recipient view kept every highlighted line inside the focused page window.
  See the [browser results](acceptance/paper-chrome/results.json).

**Verification limits.** Both browsers ran on one Windows machine. Test roles used independent storage and
self-declared bylines. The actual server and Anthropic SDK sent only the synthetic note to a loopback
stand-in. This exercises the request, stream and import, but live model quality, service access and billing
were not tested. Audio quality, OCR and use on a physical phone were not tested. No human classroom or paid
pilot has taken place in this acceptance. The [startup guide](README.md) includes the exact repeat commands.

## Earlier mathematical release

This record covers the original traffic experiment, the studio, immutable versions, work files,
independent re-runs, and a second work entered from
blank. Numeric tests and browser operations are recorded separately. Anything that was not run is listed under
[Not verified](#not-verified).

The football empirical experiment was added to the project afterwards in a separate session. It is not part of
this record; its own acceptance notes are in [cases/wx0015/](cases/wx0015/). Its unit tests are counted below
only because `npm test` runs them.

## Result in one table

| Acceptance row in the handoff | Result | Where to look |
| --- | --- | --- |
| A publishes the traffic experiment | Passed | [Alice](#alice-publishes-generation-1) |
| B challenges it and signs a finding | Passed | [Bob](#bob-challenges-and-signs-generation-2) |
| C takes over in a blank environment | Passed | [Carol](#carol-takes-over-with-only-bobs-file-generation-3) and [Erin](#erin-traces-three-generations-in-a-fourth-blank-session) |
| Inputs and records that would mislead a reader | Passed | [Failure paths](#failure-paths) |
| D creates a work from another discipline | Passed | [Dave and Frank](#dave-creates-the-amdahl-work-from-blank-frank-recomputes-it) |

For the earlier release, 58 of 58 unit tests passed and 204 of 204 browser checks passed in Chrome and in Edge, with no page
errors. No check is failing. Problems found on the way are listed under
[Checks that failed during development](#checks-that-failed-during-development).

## Environment

| Item | Value |
| --- | --- |
| Operating system | Windows 11 Home 10.0.26300 |
| Node.js | v24.21.0 |
| Browsers | Google Chrome 157.0.8103.52 and Microsoft Edge 157.0.4341.60, both headless |
| Browser driver | `playwright-core` 1.65, driving the installed browsers; no browser was downloaded |
| Clean environments | Every role gets a brand-new browser user-data directory (an independent profile), created in the system temporary folder and deleted after the run. Nothing is shared between roles except the exported files. |
| Clock | Timestamps below are UTC as written in the result files. The computer's local time is 13 hours ahead. |

## How to repeat

```bash
npm install
```

```bash
npm test
```

```bash
npm run e2e
```

```bash
node e2e/run.mjs --channel=msedge --label=edge
```

`npm run e2e` rewrites `acceptance/artifacts/`, `acceptance/e2e-results.json` and
`acceptance/browser-checks.md`. Use `--label=name` to keep a run apart from the reference run.

## Runs on record

| Run | Source tree | Browser | Finished (UTC) | Checks | Result files |
| --- | --- | --- | --- | --- | --- |
| Reference run for the original two samples | First version, before the football experiment existed | Chrome | 2026-11-16 08:14 | 204 of 204, 0 page errors | `acceptance/e2e-results.json`, `browser-checks.md`, `artifacts/` |
| Second browser | Same | Edge | 2026-11-16 08:15 | 204 of 204, 0 page errors | `e2e-results-edge.json`, `browser-checks-edge.md`, `artifacts-edge/` |
| Re-check | After the football experiment was added | Chrome | 2026-11-16 12:55 | 204 of 204, 0 page errors | `e2e-results-recheck.json`, `browser-checks-recheck.md`, `artifacts-recheck/` |
| Re-check | Same | Edge | 2026-11-16 12:56 | 204 of 204, 0 page errors | `e2e-results-recheck-edge.json`, `browser-checks-recheck-edge.md`, `artifacts-recheck-edge/` |

`acceptance/e2e-results-phase2.json` is a further run of the same script made by the football session. It
also reports 204 of 204. I did not run it and cite it only for completeness.

Every one of the 204 checks, with its expected and actual value, is in the generated table
[acceptance/browser-checks.md](acceptance/browser-checks.md). The sections below quote the values that the
handoff names.

## Numeric tests

The earlier `npm test` run passed all 58 tests.

| Test file | Tests | What it asserts |
| --- | ---: | --- |
| `tests/science.test.mjs` | 16 | The number contract of both works, verdict logic, domain, enumeration, studio validation |
| `tests/expr.test.mjs` | 10 | What the restricted interpreter computes and what it refuses |
| `tests/package.test.mjs` | 11 | Sealing, three-generation files, and five kinds of misleading file |
| `tests/samples.test.mjs` | 3 | The two files in `samples/` pass the integrity check and reproduce with the current code |
| `tests/football-*.test.mjs` | 18 | Written by the football session. They pass. They are outside this record. |

### Traffic experiment

The work computes `T_old = (N/2)/100 + 45` and `T_new = N/100 + 0 + N/100`. The tests assert exact equality.

| N (cars) | T_old (min), expected | T_old, computed | T_new (min), expected | T_new, computed | delta (min), expected | delta, computed |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4000 | 65 | 65 | 80 | 80 | 15 | 15 |
| 3100 | 60.5 | 60.5 | 62 | 62 | 1.5 | 1.5 |
| 3000 | 60 | 60 | 60 | 60 | 0 | 0 |
| 2900 | 59.5 | 59.5 | 58 | 58 | −1.5 | −1.5 |
| 2000 | 55 | 55 | 40 | 40 | −15 | −15 |

Further assertions, all passing:

- For every N from 100 to 4000 in steps of 100, the outputs equal the handoff's closed forms `45 + N/200`,
  `2N/100` and `3N/200 − 45`.
- An independent search that does not use the work's formulas enumerates flow assignments on the network and
  finds the Wardrop equilibria. Without the shortcut the only equilibrium is the even split, with the time
  `T_old`. With the shortcut the only equilibrium is everyone on A→C→D→B, with the time `T_new`. This holds for
  all 40 values of N.
- At N = 4000 a driver who switches back alone needs 85 minutes, which matches the textbook.
- N = 8000, N = 2050 and N = 0 give the status "outside the domain", no outputs, and no verdict.
- Verdicts: at 4000 the textbook claim is reproduced as stated. At 2000 it is "not tested, direction reversed"
  and the existence claim is "not a refutation", while the universal conjecture "always strictly slower" gets a
  counterexample. At 3000 the result is a tie, which is also a counterexample to "strictly slower".
- A wrongly registered value (T_new recorded as 70) yields "Baseline does not reproduce" with both 70 and 80
  in the message.
- Full enumeration of the 40 points: the new road makes everyone faster for N = 100…2900 (29 points), is a tie
  at 3000 (1 point), and makes everyone slower for 3100…4000 (10 points).

### Amdahl experiment

`S = 1 / (s + (1 − s)/p)`, absolute tolerance `1e-9`, evidence type "model derivation / deterministic
computation".

| Inputs | Expected | Computed | Difference | Within 1e-9 |
| --- | ---: | ---: | ---: | --- |
| s = 0, p = 8 | 8 | 8 | 0 | yes |
| s = 0.25, p = 4 | 16/7 | 2.2857142857142856 | 0 | yes |
| s = 0.25, p = 8 | 32/11 | 2.909090909090909 | 0 | yes |

Also asserted: p = 3.5, s = 1.2 and p = 65 are outside the domain; a continuous parameter cannot be enumerated;
an expected value may be entered as the constant expression `16/7`.

### Interpreter and work files

- 25 forms are tested and all are refused as formulas, among them `alert(1)`, `fetch(...)`, `x = 1`, `a.b`,
  `a[0]`, strings, `while(true)`, `1; 2`, arrow functions, `new Date()`, `this`, `import(...)`, `eval(...)`,
  `constructor`, `__proto__` and `globalThis`. Names on `Object.prototype` such as `toString` are neither
  variables nor functions.
- Division by zero and non-finite results are execution errors.
- A sealed record whose content is changed fails its check. A three-generation file is read back with the
  lineage Alice, Bob, Carol. A truncated file, an unknown format version, a missing ancestor and a cut record
  list are each rejected with their own status.

## Browser relay

Values are from the reference run in Chrome. The Edge run and both re-checks gave the same results with their
own version ids. All bylines are automated test roles using self-declared display names.

### Version ids

| Generation | Byline | Version id | Baseline | Exported file in `acceptance/artifacts/` |
| --- | --- | --- | --- | --- |
| 1 | Alice | `lpv-6f56fa66a042509d` | N = 4000 | `alice/add-a-road-to-the-city-who-gets-home.gen1.6f56fa66.lpaper.json` |
| 2 | Bob | `lpv-2bac9812c88c5528` | N = 2000 | `bob/add-a-road-to-the-city-who-gets-home.gen2.2bac9812.lpaper.json` |
| 3 | Carol | `lpv-731622873998203c` | N = 3000 | `carol/add-a-road-to-the-city-who-gets-home.gen3.73162287.lpaper.json` |
| 4 | Erin | `lpv-030ec4d30b2221ba` | N = 3000, question only | not exported |
| 2, a revision | Alice | `lpv-763499b30f65ddd3` | N = 4000 | not exported |
| 1, Amdahl | Dave | `lpv-d6fdb7c515d539c7` | s = 0, p = 8 | `dave/give-a-program-eight-cores-is-it-eight.gen1.d6fdb7c5.lpaper.json` |

### Alice publishes generation 1

34 checks. Alice starts with an empty library, opens the first-work template in the studio, runs the baseline
and its four checkpoints, and publishes.

| Step | Expected | Actual |
| --- | --- | --- |
| First screen | The question, one network, the shortcut not open | As expected; the second panel shows a question mark |
| Guess "get home sooner", then reveal at N = 4000 | 65, 80 | T_old = 65, T_new = 80, delta = 15; feedback says the computed answer is "get home later" |
| From the release to the source | Textbook locator and wording | "Caption of Figure 8.2, p. 232" and the saved excerpt |
| From an output to its formula | Definition and actual expression | `T_new = c_new + 0 + c_new`, substituted `40 + 0 + 40`, assumptions A1–A4 |
| Keyboard only | Slider and Enter work | One Left-arrow press gives N = 3900; Enter recomputes to 64.5 and 78 |
| Revise the release | A new version, parent unchanged | Generation 2 `lpv-763499b30f65ddd3`; generation 1 still shows the original challenge |
| Close the browser and reopen the profile | The work is still there | Same version id, 65 and 80, earlier runs listed |

### Bob challenges and signs generation 2

30 checks. Bob starts with an empty library and imports Alice's file.

| Step | Expected | Actual |
| --- | --- | --- |
| Set N = 2000 and recompute | 55, 40 | T_old = 55, T_new = 40, delta = −15 |
| Verdict on the textbook example | Not a refutation | "This run does not test this sentence"; the direction reverses relative to the baseline |
| Verdict on Braess's existence claim | Not a refutation | "Does not hold here · not a refutation" |
| Add the conjecture "always strictly slower" for all inputs | A counterexample | "Counterexample in the domain" |
| Publish | Generation 2 with parent, conditions, finding | `lpv-2bac9812c88c5528`; the page opens with Bob's statement, "Changed Total traffic (N) from 4000 to 2000 cars", and the parent |
| Refresh | The finding is still there | Found, with both verdict wordings saved |
| Parent version | Still 4000 | Lineage shows generation 1 at N = 4000 and generation 2 at N = 2000 |
| Compare the two versions | What changed and what did not | Baseline 4000 → 2000; claim C3 added as a reader conjecture by Bob; formulas and assumptions unchanged |
| Change the display name afterwards | Earlier byline unchanged | Generation 2 still says Bob |

### Carol takes over with only Bob's file (generation 3)

35 checks. Carol starts with an empty library and imports only Bob's file.

| Step | Expected | Actual |
| --- | --- | --- |
| Import | Both bylines readable | "generation 1 Alice → generation 2 Bob" |
| First thing shown | Bob's question, changed conditions, parent | As expected; Bob's result is labelled "publisher's record" and "not verified on this machine yet" |
| Re-run independently | Record and recomputed value side by side | T_old: record 55, computed 55. T_new: record 40, computed 40. Tolerance 1e-9. Status consistent. |
| Set N = 3000 | 60, 60 | T_old = 60, T_new = 60, delta = 0; a tie, and a counterexample to Bob's conjecture |
| Enumerate the whole domain | The turning point with its support | 40 points: faster for 100…2900 (29), tie at 3000 (1), slower for 3100…4000 (10) |
| Publish a domain-wide conclusion | Generation 3 | `lpv-731622873998203c`, lineage "Gen 1 · Alice → Gen 2 · Bob → Gen 3 · Carol" |

Carol's page also offers "Add evidence for this explanation" on Bob's explanation, which is marked as the
author's conjecture. The link was opened and removed again.

### Erin traces three generations in a fourth blank session

28 checks. Erin starts with an empty library and imports only Carol's file.

| Step | Expected | Actual |
| --- | --- | --- |
| Import | Three bylines | "generation 1 Alice → generation 2 Bob → generation 3 Carol" |
| Lineage | Same ids as at the publishing ends | Generation 1, 2 and 3 show exactly the three ids in the table above, with baselines 4000, 2000 and 3000 |
| Bylines | Contributions readable | Alice, Bob and Carol with what each did, plus Carol's verification of generation 2, which came with the file |
| Re-run generation 3 | Consistent | T_old 60 and 60, T_new 60 and 60 |
| Re-run generation 2 | Consistent, including the enumeration | Carol's 40 enumeration points: 40 match, 0 do not |
| Re-run generation 1 | Consistent, including earlier runs | The runs Alice and Bob left on it are recomputed one by one |
| Publish a question only | Marked as untested | Generation 4 `lpv-030ec4d30b2221ba`, "Untested question", parent conditions kept |

### Failure paths

32 checks, in one clean profile. The four test files are in `acceptance/artifacts/failure-samples/`.

| Case | How it was made | What the application showed |
| --- | --- | --- |
| Input 8000 | Typed into the value box | "N = 8000 is outside the domain" and the allowed range "100, 200, …, 4000 cars (step 100, 40 values)". No result value. No verdict for either claim. The refused attempt is kept as a run record. |
| Damaged snapshot | One value in the exported file changed without re-sealing | Import status "Integrity check failed": the content does not match its digest. Nothing was imported and the library did not change. |
| Unknown runner version | Runner set to `lp-expr` version 99, then re-sealed so the file is self-consistent | Imported for reading with the note "runner lp-expr v99 is not supported". The page says it cannot be run or verified. Re-run status "Unsupported runner version"; no value computed. |
| Wrongly recorded result | Baseline T_new recorded as 70, then re-sealed | The file passes the integrity check. Re-run headline "Baseline does not reproduce": T_new record 70, computed 80, mismatch; T_old record 65, computed 65, match. The earlier success mark is not carried over. A second attempt adds a second verification record. |
| Formula that smuggles in code | A formula replaced with `fetch("https://example.com/steal")`, then re-sealed | Imported for reading with "the work content cannot be executed". Re-run status "Expression cannot be executed". |

### Dave creates the Amdahl work from blank; Frank recomputes it

30 checks. Dave types every field into the studio form: two sources registered separately (the 1967 paper as
original research, the tutorial as the origin of the formula), three assumptions, two parameters, one output,
two claims, a baseline, two checkpoints and three guess options. No product source was changed for this work,
it uses the generic view and the generic route `#/v/<version>`, and nothing was written to the database by hand.

| Step | Expected | Actual |
| --- | --- | --- |
| Formula with an undefined variable | Flagged on the formula field | "Uses the variable "q", which is not defined yet" |
| Formula `while(true){}` | Refused | "Unrecognised character "{"" |
| Evidence type | Cannot be labelled a hardware measurement | The only option is "Model derivation / deterministic computation" |
| Run the baseline and checkpoints | Reproduce | Consistent |
| Publish | A stable id | `lpv-d6fdb7c515d539c7` |
| Processors set to 3.5 | Refused | "p = 3.5 is not a whole number" |

Frank starts with an empty library, imports Dave's file and re-runs it:

| Item | Actual inputs | Publisher's record | Computed here | Tolerance | Result |
| --- | --- | ---: | ---: | ---: | --- |
| Baseline | s = 0, p = 8 | 8 | 8 | 1e-9 | match |
| Checkpoint K1 | s = 0.25, p = 4 | 2.2857142857142856 | 2.2857142857142856 | 1e-9 | match |
| Checkpoint K2 | s = 0.25, p = 8 | 2.909090909090909 | 2.909090909090909 | 1e-9 | match |

### Teacher's review desk

15 checks. This goes beyond the handoff's acceptance rows; it is the piece aimed at a course pilot. The
teacher imports Alice's generation 1 as the assignment and takes in five files at once.

| File | Expected | Actual |
| --- | --- | --- |
| Bob's branch, from the relay | Consistent | Consistent |
| Grace's branch at N = 3500 | Consistent | Consistent |
| Heidi's branch at N = 2500 with T_new recorded 3 minutes too high | Mismatch | "Baseline does not reproduce" |
| The damaged file | Rejected | Counted as failing the content check |
| Dave's Amdahl work | Set aside | Counted as not based on this version |

The class summary downloads as a CSV file with a header and three student rows. Grace's and Heidi's files were
generated by the test script with the same core code, to stand in for students.

## Who did what

Every role in the relay was automated. No real author, reader, student or teacher has used the application.

Besides the automated runs, I looked at 18 of the 19 screenshots: nine from the reference run and nine from
the two runs just before it, in which those pages differ only in the width of a number box. The full-page
capture, number 04, was not inspected at a readable size. I also opened the traffic sample by hand in a narrow
browser pane, about 470 pixels wide, before the football experiment was added.

## Checks that failed during development

These were found by the tests or by looking at the screen, and were fixed before the final runs.

| Found by | Problem | Fix |
| --- | --- | --- |
| Unit test | `toString` was accepted as a function name, because the function table was a plain object | Lookup tables without a prototype, and own-key checks for values that come from a file |
| Browser run, page error | The studio rebuilt its form while a field was being removed, which threw an error | A guard against re-entry |
| Looking at the page | The library printed the word "null" where a section was absent | Absent sections are skipped |
| Screenshots | Thick, congested roads hid their arrowheads; the unit label on the curve overlapped a tick | Arrowheads scale with the road; the label was moved |
| First run of the browser script | Three checks waited for the wrong signal or expected the wrong wording | The checks were corrected; the application was not changed |

## Not verified

- **Real people.** Whether a new author can publish a work unaided, and whether readers pass their branch on,
  has not been observed.
- **Two physical computers.** The clean environments are separate browser profiles on one computer. The files
  were not moved to another machine.
- **Other browsers.** Only Chrome 157 and Edge 157 were run, both Chromium-based. Firefox and Safari were not.
  Both use the same JavaScript engine family as Node.js, so numeric agreement across different engines was not
  exercised.
- **Phones and touch.** One screen was looked at in a narrow pane. No touch device was used.
- **Drag and drop.** The earlier work-file relay used the file chooser. The PDF suite above also exercises the PDF drop target.
- **Accessibility.** The slider and the Enter key were checked. No screen reader was used and no audit was
  done.
- **Network traffic.** The formula that smuggles in code is refused at parse time and never evaluated. Network
  traffic was not monitored during that check.
- **Identity.** A byline is a self-declared display name, and a digest is not a signature. Someone who edits a
  file and re-seals it under another name is not detected as a forger. The application detects damage,
  incomplete files and results that do not reproduce.
- **Amdahl's 1967 paper.** Its text could not be retrieved while the work was written, so the work carries no
  excerpt from it and says so. The excerpts for Braess's paper, the textbook chapter and the tutorial were
  checked against the publisher's metadata, the authors' preprint and the tutorial page on 2026-11-16.
- **Scale.** The review desk was run with five files. The library was not tested with many works or a large
  class.
- **Loss of browser data.** Clearing site data removes the library. There is no backup other than exporting
  work files, and drafts cannot be exported.
- **Accounts, hosting, payment and pricing.** Not built, as the handoff leaves them to the pilot decision.

## What is returned

| Item | Where |
| --- | --- |
| Source that starts with one command | `npm start`, see [README.md](README.md) |
| Original importable works from this historical run | [Traffic](acceptance/artifacts/alice/add-a-road-to-the-city-who-gets-home.gen1.6f56fa66.lpaper.json) and [processor speedup](acceptance/artifacts/dave/give-a-program-eight-cores-is-it-eight.gen1.d6fdb7c5.lpaper.json) |
| The relay files | `acceptance/artifacts/alice/`, `bob/`, `carol/`, `dave/` |
| Failure samples and the class summary | `acceptance/artifacts/failure-samples/`, `simulated-students/`, `teacher/` |
| Every browser check with expected and actual values | `acceptance/browser-checks.md` and the three other `browser-checks-*.md` files |
| Screenshots | `acceptance/artifacts/screenshots/` |
