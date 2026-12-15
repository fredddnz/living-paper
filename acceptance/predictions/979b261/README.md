# Predict a finding · experimental build

The same two methods trade places when the reader switches data splits. Try the question before reading the results below.

1. Build the static site with `npm run build:site`. Serve `dist` on localhost and click **Try a prediction · Synthetic PDF**.
2. Pick Cedar, Kite or Same. Choose **Lock in my guess**, then **See page 6**. Check the two marked rows yourself.
3. Choose **Ask a classmate**. Open that link in a fresh browser on the same machine and supply [this exact six-page PDF](prediction-demo.pdf). A localhost link only works on its host. The URL fragment contains a protocol version and two hashes. It carries neither the PDF nor the first reader's answer. Anyone who already has a possible matching file can compare its hash.
4. In the first browser, choose **Try another condition**. The second round uses a different pair of printed rows. No new observations are simulated.

[Before the choice](choice-390.png) · [After the choice](locked.png) · [Source highlights](source.png)

## Check the arithmetic

| Synthetic table | First error | Second error | Lower error | Absolute gap |
| --- | --- | --- | --- | --- |
| Test, page 6 | Cedar 2.5 | Kite 2.0 | Kite | 0.5 kWh |
| Training, page 6 | Cedar 1.0 | Kite 1.4 | Cedar | 0.4 kWh |
| Separate browser-generated office PDF | Fern 4.5 | Larch 8.8 | Fern | 4.3 kWh |

These are comparisons of reported numbers. The reader does not retrain a model or verify the authors' underlying data.

## Frozen run on 15 December 2026

Pro6000 ran an isolated export of the [candidate](revision.txt) with Node 24.24.0, Playwright Core 1.65.1, Chrome 159 and Edge 155. The [command log](run.txt) records the Git tree, UTC times and exit codes. The tree matches commit `979b2612861ddeed9ce148000012eabe208ce936`. Documentation and evidence were added afterwards.

| Check | Result | Evidence |
| --- | --- | --- |
| Static build | Passed | [Build](build.log) |
| Node | 188 passed, 0 failed, 0 skipped | [Test names](unit.log) |
| Prediction | Chrome and Edge passed | [Chrome](prediction.log) · [Edge](prediction-edge.log) · [Assertions](../../../e2e/prediction.mjs) |
| Static site under a subpath | Chrome and Edge passed | [Chrome](site.log) · [Edge](site-edge.log) |
| Guided stories | 13/13 in Chrome | [Stories](stories.log) |
| Battery Trader | 20/20 in Chrome | [Trader](trader.log) |

The [24 cases](../../../docs/superpowers/specs/prediction-cases.v1.json) ran through [synthetic text layouts and invitation checks](../../../tests/prediction.test.mjs). They do not represent 24 independently rendered PDFs. The browser suite used the sample PDF and a second PDF printed from HTML. It checked the two marks, keyboard choice, clipboard refusal, wrong PDF, changed question, a fresh browser context, local deletion after reload, storage failure and another upload after replay. The test also monitored external requests on the observed pages.

Earlier runs exposed a duplicate dialog, conflicting captions and a stale invitation that could block the next file. The final candidate closes the existing dialog, checks the caption and clears a successful invitation. **Exit invitation** leaves an unmatched invitation. Uncheck **Offer predictions when possible** before opening an ordinary PDF to go straight to guided reading.

## Reproduce

Use the candidate revision with its locked development dependencies and installed Chrome and Edge channels. The Linux run mapped the channels to existing private browser installations. With standard installations, run the following from the repository root.

```sh
node tools/build-site.mjs
node --test 'tests/*.test.mjs'
node e2e/prediction.mjs
node e2e/site.mjs
node e2e/stories.mjs
node e2e/trader.mjs
LP_BROWSER=msedge node e2e/prediction.mjs
LP_BROWSER=msedge node e2e/site.mjs
```

Set `LP_EVIDENCE` to an existing output directory for prediction screenshots. The archived [320](choice-320.png), [390](choice-390.png), [768](choice-768.png) and [1440](choice-1440.png) pixel screenshots and reveal views are from the last run, Edge. To check the 16 original files, run `sha256sum -c hashes.txt` in this directory. The [sample generator](../../../public/core/prediction-sample.js) produced the companion PDF separately. Its SHA-256 is `7dcafa40d7f7ed81d1846b6a36b8502f430bc559f1b341c6c0d6055e453be902`.

## Independent review

Claude Code Opus 5.5 at extra-high effort reviewed the candidate code, screenshots and recorded results through Orca. It independently checked the three gaps and passed the experimental draft. The reviewer read the evidence and did not run the suites. Qwen on Pro6000 generated implementation and test code, with Codex coordinating integration and checks.

The review raised a possible broken invitation after changing conditions. [Additional Chrome and Edge checks](peer-extra.md) on the same tree confirmed that only the initial condition can be shared and that returning to it restores the same invitation. Both browsers also exited a tampered link and opened another PDF. These supplemental assertions ran in a temporary test copy. They are recorded separately from the main suite.

## Limits

The [compiler](../../../public/core/prediction.js) examines up to 32 pages for a narrow English table structure with a numbered caption, comparable methods, an explicit shared group and a supported error metric. Many real papers will open in guided reading. No model receives a reader's PDF in this static flow.

Open invitations in a fresh tab. Changing only the fragment of an already loaded page can leave the exit button hidden. Reloading the page resets the prediction preference.

The [plan](../../../docs/superpowers/plans/2026-12-15-paper-predictions.md) calls for further testing. The held-out 50-paper evaluation, classroom study, commercial validation and optional model-assisted expansion have not run. The screenshots and test logs support a development preview only.
