# Living Paper

Drop any paper on the library page. In seconds you get an **instant read** built on your computer from the
words and numbers in the PDF. One click further, Claude turns it into a **living version**: a narrated show
with animated pictures, a guess before the answer, the real page with the quoted words highlighted, and then
sliders that recompute the paper's own numbers while you watch. Every quote is checked against your PDF and
every number is recomputed here before the show plays.

Several papers can be joined into a **paper machine**: a chain that answers a question none of them answers
alone. Numbers roll from paper to paper, every joint between two papers is marked as an assumption you can
change, and pulling a paper out shows exactly what it carried (see [Join several papers](#join-several-papers)).

The author studio turns a living version into a fixed, exportable work. Readers can challenge it under their
own bylines, change its conditions and give the file to someone else for an independent calculation.

The PDF viewer, the checks, the pictures, the models and the library run on your computer. Drafting a living
version is the one step that uses a model, and only when you ask (see [Bring a paper to life](#bring-a-paper-to-life)).
The football experiment has its own [release guide](cases/wx0015/RELEASE_README.md).

## Start it

You need Node.js (version 24.21.0 was used) and a Chromium-based browser (Chrome 157 and Edge 157 were used).
The local reading and experiment features start with Node alone. The PDF renderer is included in the source tree.

```bash
npm start
```

Then open [Living Paper on this computer](http://127.0.0.1:4173/). To use another port, run

```bash
node server.mjs --port 4174
```

On Windows PowerShell, use `npm.cmd` in place of `npm` if script execution is restricted.

The library is stored per address. `http://localhost:4173`, `http://127.0.0.1:4173` and another port are three
separate libraries, so a work published at one address does not appear at another. That is also a quick way to
get a clean environment on one computer.

## One-Minute Battery Trader

Open **Trade one round** in the library or go directly to [the battery trader](http://127.0.0.1:4173/#/trader).
Pick a forecast and settle a one-MWh trade. The first three-hour teaching market gives Forecast A a $30 profit
and Forecast B a $10 loss, even though B has the smaller mean absolute error. All built-in prices are synthetic.
The trading assumptions and their connection to the four-paper energy example are available below the chart.

1. Select **Challenge on another period**. Choose a different teaching market or enter three actual prices,
   two forecasts and a source note. Settle the new round, write your finding and publish it under a display name.
2. Download the challenge and give the `.lpaper.json` file to another reader. It includes the price series,
   formulas, selected forecast, recorded outputs and parent edition. A byline is self-declared.
3. In a fresh browser, use **Open a challenge file**, then **Re-run on this device**. The reader compares the
   publisher's profit with a fresh calculation and can download the edition with their verification attached.

To try the receiving end first, open the [Late rally challenge file](acceptance/trader-chrome/late-rally-challenge.lpaper.json)
in the game. It is the file handed to a fresh browser during acceptance.

### Use this interaction for another paper

Supply the paper's choices, formula, units, and evidence for the alternative scenario. `scenarioChoices` handles
selection and reveal, `scenarioByline` captures the reader's finding, and `scenarioReceipt` shows the chosen outcome
from the local verification. [Shared reader controls](public/ui/scenario-round.js)

Pass the parent edition, changed `lp-expr` spec, inputs, display name and statement to `publishScenarioChallenge`.
An optional `claimId` targets a specific claim on a multi-claim work. The same import and verification services
carry and replay it. A traffic example uses these controls to test 2,000 commuters and display travel time in minutes.
[Publication service](public/services.js) · [Traffic example](e2e/fixtures/traffic-round.mjs) · [Print-room calculation tests](tests/scenario-challenge.test.mjs)

## Test it

```bash
npm ci
npm test
npm run e2e:stories
npm run e2e:paper
npm run e2e:enliven
npm run e2e:machine
npm run e2e:trader
node e2e/run.mjs --label=my-relay
```

`e2e/machine.mjs` plays the paper machine, pulls each paper out and puts it back, turns every knob, opens
several PDFs at once (two files with one name, the same file twice, eleven files) and proves that no model is
asked. With `--papers=<folder>` (subfolders included) it also opens the machine's four real PDFs and checks
that every quote is highlighted on its page. Results go to `acceptance/machine-chrome/`.

`e2e/enliven.mjs` follows a PDF from the library to a living version through each route without calling a
model: the test plays the coding agent for the inbox, and a stand-in program replaces Claude Code. Give it a
folder of real papers with `--papers=<folder>`: every PDF there that has a living version in `papers/living/`
is opened, drafted through the inbox, played, guessed and taken over. The pictures can be seen moving on
their own at `/pictures.html`.

The locked dependencies include PDF.js for Node tests, Playwright for the already-installed browsers and
the optional Anthropic SDK. Unit tests cover the numeric results, an independent equilibrium search, package
integrity, source matching and drafting. The story test prints fresh PDFs with varying coefficients, compares
printed observations with computed values and follows a second reader through an independent import. Its
results are in `acceptance/stories-chrome/`. The PDF authoring test uses a fixed reply from a local model stand-in
and writes results and screenshots to `acceptance/paper-chrome/`. It needs no API credit.

```bash
node e2e/stories.mjs --channel=msedge
node e2e/paper.mjs --channel=msedge
node e2e/run.mjs --channel=msedge --label=my-edge-relay
```

Each role in the author and reader relay gets a fresh browser profile. The PDF suite uses isolated browser
contexts. The local textbook PDF enables an additional check against the original edition.

Options for `node e2e/run.mjs`:

| Option | Effect |
| --- | --- |
| `--channel=msedge` | Use Microsoft Edge |
| `--label=name` | Write to `acceptance/artifacts-name/`, `e2e-results-name.json` and `browser-checks-name.md`, leaving other runs alone |
| `--update-samples` | Issue and replace the two indexed samples after a successful run. Place the matching chapter in `papers/local/` first so the author can check its excerpts. |
| `--headed` | Show the browser windows |

What was actually run, with expected and actual values, is in [ACCEPTANCE.md](ACCEPTANCE.md).

## Bring a paper to life

1. Open the library and drop a PDF anywhere on the page (or choose **Open a PDF**). The instant read opens.
2. Under it, the card **Bring this paper to life** offers the route that works on this computer:

   | Route | What it needs | What leaves this computer |
   | --- | --- | --- |
   | **Bring it to life** with the Anthropic API | `ANTHROPIC_API_KEY` in the server's environment and `npm install` | the PDF, sent to Anthropic, billed to that key |
   | **Bring it to life** with Claude Code | the `claude` program on this computer, signed in to your account (`claude auth login`) | the text of the pages, sent to Anthropic through Claude Code; it uses your subscription, never this server's API key |
   | **Hand it to my coding agent** | Claude Code, Codex or another agent already open in this project | nothing by itself: the PDF, its page texts and the instructions are written to `papers/inbox/`, and your agent decides |
   | **Use any chat assistant** | any assistant that reads PDFs | whatever you give it: download the kit, give it the kit and the PDF, choose its answer file |

   For the coding-agent route the card shows one line to paste into your agent, for example
   `Draft a living paper: follow papers/inbox/<name>.request.md`. When the agent writes the draft file, the page
   carries on by itself.
3. The draft is checked before you see it: every quote is searched on the page it names, every registered
   number is recomputed, the guess must have exactly one right answer and every picture must draw. With the
   API and Claude Code routes, a draft that fails is sent back to the model with the list of problems, up to
   twice. A paper with nothing numeric to explore (an essay, a policy text) is told so, and keeps its instant read.
4. The living version plays at once. Press play, make the guess, pause at any moment and choose **Take the
   controls**: the sliders below start from the exact conditions of that moment. **Edit in the studio** opens the
   draft for review and publishing.

How a paper comes alive depends on what it contains. A paper with a formula becomes a model whose inputs
are sliders. A paper that reports results for a few groups, methods or scenarios becomes a step-through of
those printed results, each one named and traceable to its table. `papers/living/` keeps three examples made
from real papers this way (see [papers/README.md](papers/README.md)); opening any of those PDFs offers its living
version at once.

| Environment variable | Effect |
| --- | --- |
| `ANTHROPIC_API_KEY` | enables the API route |
| `LIVING_PAPER_MODEL` | the model for the API route (default `claude-opus-5-5`) |
| `LIVING_PAPER_CLAUDE_BIN`, `LIVING_PAPER_CLI_MODEL` | the Claude Code program and an optional model for it |
| `LIVING_PAPER_ENGINE` | `api` or `claude-cli`: the route used when a request names none |
| `LIVING_PAPER_INBOX`, `LIVING_PAPER_LIBRARY` | where the inbox and the kept living versions are |
| `LIVING_PAPER_MACHINES` | where the paper machines are (default `papers/machines`) |

## Join several papers

Choose or drop up to ten PDFs at once. Each one is read and kept on this computer, the same file counts once,
and two different files with the same name stay apart. With more than ten, you choose which ten before any
file is opened. The shelf that opens lists the papers and every **paper machine** that joins at least two of
them.

A machine is a short chain of steps. Each step is one of three kinds, and each looks different on screen:

| Step | What it is | On screen |
| --- | --- | --- |
| from a paper | a number computed by that paper's living version, with the page it comes from | a card in the paper's colour; **Page n** opens the PDF there with the words highlighted |
| assumption | a formula that joins numbers from two papers, with a sentence saying what it assumes | a dashed card; **What it assumes** opens the sentence |
| second opinion | another paper's finding, quoted, that points the same way or against | a dotted card hung under the answer |

Each question first asks for a guess. Then the numbers roll along the pipes, the answer appears and the
knobs open: the parameters of the papers (a forecasting model, a storage technology) and the assumptions of
the machine (charges per day). **Which knob matters most?** sweeps each knob and ranks them. **Pull out** a
paper and its cards become gaps: everything that needed it turns to "?", with the kind of study that would fill
the gap, and everything else keeps its number. **Still open** lists the questions no paper in the machine
answers.

The machine kept with the project, `forecast-battery`, asks whether a 3% better price forecast makes a battery
earn 3% more, and whether trading on prices pays for the battery. It joins a New Zealand forecasting study, a
Hungarian trading study, a storage-cost study and a solar-farm design study (see
[papers/README.md](papers/README.md)). It plays from the library without any PDF; the PDFs add the pages and
the quote check. A machine whose numbers do not reproduce, or whose joint has no stated assumption, is not
played.

## Start with a PDF

1. Choose **Open a PDF**, drag a file onto the cover, or choose **Play a sample**. You can read immediately
   with no account or API key. An edition with a published work opens that work. **Your papers** opens the
   automatically generated story for any PDF saved in this browser.
2. Move between scenes or let the opening passage play. A prediction waits for your guess. **Read page**
   opens the source at the cited passage. The full PDF is available there too. **Voice off** switches on
   narration when the browser has a local voice installed.
3. In the [ball example](samples/bounce-note.pdf), guess whether the rebound height increases. Choose
   **Try the equation** and set the release height to 75 cm. The live result and the value printed on page 2
   are both 48 cm. **Animate input** sweeps the reported heights and can be stopped at any point.

| What the text layer contains | What the reader can do |
| --- | --- |
| An ordered method | Play, pause or jump between the authors’ steps and open each step on its original page. |
| An explicit comparison with compatible units | Predict the direction, reveal the two values and see the original sentence. |
| A captioned table with aligned column labels and a numeric result | Scrub complete rows and compare the reported observations. |
| A supported equation on a single line with one to three input variables | Move its inputs and recompute the curve. When a labelled table matches the variables, compare the printed and computed values side by side. Otherwise the control ranges are illustrative. |
| Qualitative prose | Fill in a missing word from a finding and trace terms across the selected passages. |
| Only page images or no usable passages | Pan and magnify the actual page, or play a top-to-bottom scan. |

The automatic reader examines up to 32 pages and stops at a recognised bibliography. Text order, headings,
table alignment and equation layout affect which scenes appear. Counts refer to selected passages.
Image-only pages use the visual lens when the document has no usable text for a story. OCR, mathematical
typesetting reconstruction and running a paper’s external code are outside this reader. Every original
page can still be opened.

### Publish an experiment

From a recognised equation, choose **Edit this experiment in the studio**. Review the source author,
units, input ranges and any differences from the printed rows. Run the baseline and checkpoints, add a
byline, then publish and export. A recipient can import the work file in an empty browser profile and
recompute the results.

For an example with an authored tour, drop the [processor teaching note](e2e/fixtures/mini-paper.pdf),
choose **Open author studio**, then **Import a draft file** and select its [editable draft](e2e/fixtures/mini-paper.draft.json).
Check the five excerpts, run the baseline and checkpoints, then publish. Pause during the processor sweep
and choose **Take the controls** to continue at the same input. With a serial fraction of 0.25, four
processors produce a speedup of 16/7 and eight produce 32/11.

For other papers, authors can enter the model themselves, import a structured draft, or request a draft
with Claude. For the last option, install the locked dependencies, configure `ANTHROPIC_API_KEY` in the
server environment, and restart the server. An author may override the configured model with
`LIVING_PAPER_MODEL`. The button sends the full file using that account's API credit. Check the suggested
formulas, assumptions, evidence and rounding before issuing a version. A matching quotation establishes
where the wording appears. The scientific interpretation still needs review.

## Try the traffic challenge

1. Open the library. Under **Try an experiment**, open *Add a road to the city: who gets home sooner?*
2. Guess what happens when the shortcut opens, or skip the guess. With 4,000 cars the travel time goes from 65
   to 80 minutes, and the picture shows where the traffic moved.
3. Take the challenge: set the total traffic to 2000 and recompute. The two networks now show 55 and 40
   minutes. Try 3000 for a tie.
4. Read **Verdicts**. Each claim gets its own answer: the textbook example is not refuted by a run at a
   different volume, while a conjecture about the whole domain is.
5. Under **Publish my finding**, write what you found and sign it. This creates generation 2 and leaves
   generation 1 untouched.
6. Click **Share work file**. Open the application at another address (for example
   `node server.mjs --port 4174`), import the file there, and click **Re-run independently**.

To create your own work, use **New work from blank**. The second sample,
*Give a program eight cores: is it eight times faster?*, was entered that way through the form.

## The two sample works

| File in `samples/` | Work | Byline | How it was made |
| --- | --- | --- | --- |
| [Traffic work file](samples/add-a-road-to-the-city-who-gets-home.gen1.6c8d2666.lpaper.json) | Braess's paradox on the four-node textbook network | Alice | Nine scenes, four matched excerpts and a signed release exported through the studio |
| [Processor work file](samples/give-a-program-eight-cores-is-it-eight.gen1.e1c2b393.lpaper.json) | The idealised Amdahl formula | Dave | Entered from a blank form and exported during the same run |

Alice and Dave are automated test roles. Their bylines are self-declared test names, not real people.

## What a work contains

A work is built around one claim that can be tested.

| An author enters | A reader can check |
| --- | --- |
| Sources: title, authors, year, link, a short excerpt and where to find it. Original research, textbook examples and the author's own recomputed variants are registered separately. | Clicking a claim shows the excerpt saved with the version, the page or figure, and whose statement it is. |
| Claims with their reach: one instance, the existence of some case, or all inputs in the domain. Each has a test expression. | Which sentence a run actually tests, and which sentences are the original authors' and which are a reader's conjecture. |
| Assumptions with stable ids, adjustable parameters with units and allowed values, outputs with formulas. | From any output to its formula, the assumptions it relies on, and the expression actually executed with the values of this run. |
| Baseline inputs, expected outputs, checkpoints and an absolute tolerance. The evidence type is "model derivation / deterministic computation". | The unrounded values of this run next to the registered values. Display rounding only affects the screen. |
| A challenge, optional guess options, a byline and a licence note. | The lineage: who published which generation and what they changed. |

### Verdicts aim at the claim

| Situation | Verdict |
| --- | --- |
| The run uses exactly the conditions of a "this instance" claim and matches its registered values | Reproduced as stated |
| Same conditions, different values | Baseline does not reproduce, with both sets of values kept |
| The conditions differ from a "this instance" claim | The sentence is not tested; the direction is reported as reversed, tied or unchanged relative to that baseline |
| The test holds for a "there exists" claim | A witness |
| The test fails for a "there exists" claim | Not a refutation |
| The test holds for a "for all inputs" claim | Holds here, which is not a proof |
| The test fails for a "for all inputs" claim | A counterexample in the domain |
| An input is outside the allowed values | No verdict; the allowed range is shown |

A statement about the whole domain can be backed by **Enumerate the whole domain**, which computes every
allowed point and attaches the table to the finding so that a later reader can recompute it point by point.

## Versions, records and work files

There are four kinds of record: a version (a release snapshot), a run, a finding or question, and a
verification. Each record is sealed: its id is derived from the SHA-256 digest of its content, and it is never
modified afterwards. Changing a published work always creates a new generation that points to its parent.

A work file (`*.lpaper.json`) carries the head version, all of its ancestors, and the runs, findings and
verifications made on them. Importing a file:

| The file | Result |
| --- | --- |
| Is intact and complete | Imported. Its results are labelled as the publisher's records until you re-run them. |
| Was damaged or changed after export | Integrity check failed. Nothing is imported. |
| Lacks an ancestor or has dangling references | Incomplete references. Nothing is imported. |
| Declares another format version | Unsupported format. Nothing is imported. |
| Is intact but needs an unknown runner version, or its formulas cannot be parsed | Imported for reading only. It cannot be run or verified. |

**Re-run independently** reads the locked version, recomputes its baseline, its checkpoints and every earlier
run that came with the file, and puts the publisher's record next to the value computed here. A publisher's
earlier success mark is never carried over.

Two limits are stated plainly in the interface:

- A byline is a self-declared display name. The application does not verify identity.
- A digest is a consistency check. It detects damage and accidental change. It is not a signature, so it does
  not prove who wrote a file.

## The restricted expression language

Formulas and test expressions use `lp-expr` version 1: numbers, named variables, `+ - * / ^`, parentheses,
comparisons, `and`, `or`, `not`, and the functions `min`, `max`, `abs`, `sqrt`, `floor`, `ceil`, `round`,
`exp`, `ln`, `log10`, `near(a, b, tolerance)` and `if(condition, a, b)`.

There is no assignment, no loop, no member access, no string and no network call. The interpreter never calls
`eval` or `Function`. A work file whose formula contains anything else is imported for reading only and is
reported as not executable.

## Teacher's review desk

The review desk is the part aimed at a first paid pilot with a course.

1. Pick a published version as the assignment and download its work file for the class.
2. Students change a condition, publish a finding under their own names, export and hand the file back.
3. Take in all the returned files at once. Each file is checked for integrity, confirmed to descend from the
   assignment version, and re-run on the teacher's computer.
4. The class portfolio lists each student's conditions, finding, registered result and the result of the
   re-run. Download it as a CSV file.

A student file with a wrongly recorded result is reported as a mismatch, and a file that is not based on the
assignment is set aside.

Accounts, verified identity, hosting, synchronisation between computers, payment and pricing are not built.

## Project layout

```text
server.mjs                  loopback HTTP server for the application and sample work files
server/draft-route.mjs      drafting routes (API, Claude Code, the inbox), the check and the repair round
server/machine-route.mjs    lists the paper machines and serves one with its living versions (read-only)
public/
  index.html, app.js        page shell and routing
  store.js, services.js     browser storage (IndexedDB) and shared actions
  core/expr.js              the restricted expression interpreter
  core/model.js             validation, execution, verdicts, enumeration, version diff
  core/pkg.js               sealing, work files, import checks, independent verification
  core/records.js           versions, runs, findings, verifications
  core/templates.js         the first-work template
  core/draft.js, tour.js, reading.js
                            draft conversion, quote matching, scene timing and local PDF stories
  core/draft-check.js       the automatic check of a drafted living version
  core/visuals.js           the animated pictures: kinds, validation and the numbers of one run
  core/examples.js          two complete example works used by the tests and the picture gallery
  ui/visuals.js, fx.js      drawing and moving the pictures; confetti, counting numbers, reactions
  ui/tour.js, lab.js, preview.js
                            the show, the live lab, and the page that plays a draft or a published work
  ui/enliven.js             the card that turns an instant read into a living version
  ui/studio-visuals.js      the pictures section of the studio
  pictures.html, pictures.js
                            a gallery of every kind of picture
  core/story-evidence.js    recognised printed equations, comparisons and tables
  ui/story.js, story-scenes.js
                            interactive PDF reader, animations, source navigation and equation handoff
  ui/home.js                library and import (one PDF, several at once, or a work file)
  core/machine.js           paper machines: the check, the chain, pulling a paper out, which knob matters
  ui/machine.js, shelf.js   the page of a machine and the shelf of papers opened together; machine.css
  ui/reader.js              the reader view of a release
  ui/experiment.js          guess, change a condition, recompute
  ui/network.js, chart.js   the road-network view and the generic curve
  ui/verifyview.js          publisher's record next to the value computed here
  ui/editor.js              the studio
  ui/studio-paper.js, pdf.js, paper.js, tour.js
                            PDF authoring, page highlights, playback and handoff to the experiment
  vendor/pdfjs/             bundled PDF renderer, worker, assets and licence
  ui/lineage.js             lineage and the comparison of two versions
  ui/desk.js                teacher's review desk
  football*, core/football*, ui/football*, core/wx0015-*, wx0015.lpaper.json
                            the football empirical experiment (see cases/wx0015/)
samples/                    two importable works, their index and the original ball teaching PDF
tests/                      unit tests
e2e/run.mjs                 browser acceptance for the mathematical works
e2e/paper.mjs, fixtures/    PDF browser relay and the redistributable teaching note and draft
e2e/stories.mjs             unfamiliar PDF, desktop and narrow-screen story acceptance
e2e/enliven.mjs             from a PDF to a living version through each drafting route, and real papers
e2e/machine.mjs             paper machines and the shelf of several PDFs
papers/                     local PDFs, the inbox for coding agents, the kept living versions and the paper
                            machines (see its README)
e2e/football*.mjs           browser acceptance for the football experiment
cases/wx0015/               the football case: handoff, usage, scripts, local evidence
acceptance/                 results, generated check tables, exported works, screenshots
archive/zh-CN/              snapshot of the earlier Chinese-language build; unmaintained, safe to delete
site/                       public project homepage and real trading screenshot
```

## Data and privacy

The browser stores selected PDFs, drafts, works, runs and bylines in IndexedDB for the address in use.
Clearing site data removes them. An exported work carries its model, history, PDF fingerprint, quoted text,
page numbers and scenes. Recipients supply their own copy of the PDF to display exact page highlights.
Keep your source PDFs as well as exported work files. Source links open on click. Requesting a Claude draft
is the optional external transfer described above.
