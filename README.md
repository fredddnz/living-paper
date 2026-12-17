# Living Paper

**Can a better forecast lead to a worse decision?** This one-minute game simulates three hours of battery trading. In the opening round, the forecast with the smaller average error loses $10. The other earns $30. Change the prices and see when the answer flips.

**[Play One-Minute Battery Trader](https://living-paper.zhengfucheng0506.chatgpt.site/app.html#/trader)** · [Explore the library](https://living-paper.zhengfucheng0506.chatgpt.site/) · [See a replay check](ACCEPTANCE.md)

**My role** · [Fucheng Zheng](https://github.com/fredddnz) · Independent research software  
I designed the experiment around a second reader. They can open a small file in a fresh browser, rerun the calculation and compare it with the author’s result. I used AI-assisted development to build the reader and the checks.

[![Battery Trader with fictional prices. Forecast B sells in hour three, with a ten-dollar loss.](site/media/battery-trader.png)](https://living-paper.zhengfucheng0506.chatgpt.site/app.html#/trader)

## Try it

1. Choose a forecast and press **Settle trade**. The chart reveals the simulated prices. Compare the sale hour each forecast selected with the price at that hour.
2. Select **Challenge on another period**, play a different market or enter your own prices, then publish your finding under a display name.
3. Download the challenge. A second reader opens the file in a fresh browser and selects **Re-run on this device** to compare the recorded and recomputed profits. [Try a ready-made challenge](acceptance/trader-chrome/late-rally-challenge.lpaper.json)

## What happens if a result changes?

In a [recorded browser test](acceptance/trader-chrome/results.json), a file claimed a $41 profit on a $40 trade. The reader recalculated the profit and flagged the mismatch. A damaged file failed a separate integrity check. These checks establish whether the calculation agrees with the recorded inputs. The prices are fictional and the byline is self-declared.

## Where to read the code

| Start here | What to look for |
| --- | --- |
| [Battery trading rule](public/core/battery-trader.js) | How the forecast picks a sale hour and how observed prices determine profit and forecast error. |
| [Reader controls](public/ui/scenario-round.js) and [scenario publication](public/core/scenario-challenge.js) | How another paper can reuse the choice, byline and result comparison. |
| [Work files and independent verification](public/core/pkg.js) | How an edition carries its assumptions, formulas, parent and recorded runs to a new browser. |
| [Browser acceptance](e2e/trader.mjs) | The handoff from author to challenger to verifier, including a recorded result that disagrees with the calculation. |

## Development previews

Two public proposals extend the same idea. The [Auckland transport experiment](https://github.com/fredddnz/living-paper/pull/2) lets readers change bus uptake and compare simulated arrivals. The [multi-paper comparison](https://github.com/fredddnz/living-paper/pull/1) shows what happens when a reader removes a source. The live demo above opens Battery Trader.

## The idea

A figure in a paper usually shows the conditions its authors chose. A reader might reasonably ask what happens under different conditions. Living Paper gives that question a place to live alongside the original finding. A reader can test a change and hand someone else the exact experiment needed to examine it.

- **For readers and classes**, [open a paper](https://living-paper.zhengfucheng0506.chatgpt.site/app.html#/) or start with a teaching example. Follow an animated explanation, make a prediction and take over the controls.
- **For authors**, bind a PDF, mark source excerpts, describe the assumptions and publish a portable edition. Model-assisted drafting is available in the local app. Authors review the draft and its numerical checks.
- **For research teams**, [explore the four-paper energy example](https://living-paper.zhengfucheng0506.chatgpt.site/app.html#/machine/forecast-battery). Change a stated assumption or remove one study to see which conclusions still have evidence.

The goal is for a research claim to travel with the evidence and instructions another reader needs to test it. The battery game uses constructed teaching prices. Its display names are self-declared. Uploaded PDFs and saved work stay in the visiting browser on the public demo.

## Create from several papers

Open **Create from papers** in the local app to preview 1–10 PDFs. A private draft lets you predict a comparison, remove a source and give another reader a challenge to re-run. The private model service powers new drafts. Saved works can be played independently.

- [Three translation papers](public/examples/translation-metrics.lpaper.json) show what happens when the selected passages cannot support a numerical comparison.
- [Two device cohorts and a distractor](public/examples/device-comparison.lpaper.json) demonstrate a 12.5-percentage-point difference using synthetic teaching data.
- Read the [operator guide](docs/public-authoring.md), the [comparison rule](public/core/paper-observations.js) or the [acceptance record](acceptance/public-author/README.md).

## Run locally

Use Node.js 24 or later to run the local app.

```sh
git clone https://github.com/fredddnz/living-paper.git
cd living-paper
npm start
```

Open [the local library](http://127.0.0.1:4173/) or [play the trader](http://127.0.0.1:4173/#/trader). The local reading and trading paths work without an API key. To run the tests, use `npm ci`, then `npm test`. With Chrome or Edge installed, run `npm run e2e:trader`.

`npm run build:site` produces the static public edition in `dist/`. It includes the browser app, the two teaching works, the sample challenge and the curated research examples. The local server also supports optional agent drafting and a private filesystem inbox.

[Guide to the full application](GUIDE.md) · [Acceptance evidence](ACCEPTANCE.md) · [Research sources and sample permissions](papers/README.md)
