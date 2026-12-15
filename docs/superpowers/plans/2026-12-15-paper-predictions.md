# Predict a finding — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn a supported comparison in an unfamiliar PDF into a blind prediction, a source-backed reveal and an invitation another reader can replay with their own copy.

**Architecture:** Keep PDF parsing, deterministic validation, presentation and sharing separate. Reuse the existing local reader and restricted evaluator. Treat every extracted value and any future model output as an untrusted candidate until the original page supports it.

**Tech stack:** English HTML, CSS, ES modules, Node.js 24+, vendored PDF.js, IndexedDB, Web Crypto and Playwright Core. No new runtime dependency for this release.

**Spec:** [Experience, evidence and pilot](../specs/2026-12-15-paper-predictions.md) · [24 synthetic acceptance cases](../specs/prediction-cases.v1.json)

**Status:** Design for implementation. No boxes below are completion claims.

## Ownership and global constraints

- Codex and Claude Code Opus 5.5 Extra high own planning. The implementation worker is Pro6000, launched through Orca. Only a verified remote workspace may execute the implementation. The model name or a running Orca tab alone cannot establish the execution host.
- Use the branch containing this plan, derived from the playable site plus the README merge at `5e57eee`. Do not reset the remote authoring checkout or merge PR #1 as a shortcut. If a different branch or uncommitted changes are present, isolate the approved source first and retain all work.
- A local browser can exercise the static frontend. No local or cloud paper-model inference. The optional paper model must run on Pro6000 and may not automatically receive manuscripts from visitors.
- No new public endpoint, credentials, analytics, class roster, payments or automatic publication. No original PDF, identifying filename, student response or private excerpt in Git or public logs. Use synthetic material for published evidence.
- Keep the current reader, source viewer, teaching note, signed trader package and Auckland re-run compatible. No automatic promotion of a reading slide into a scientific result.
- Ship the two-row comparison first. Defer general OCR, free-form generation, multi-paper synthesis and class aggregation. Freeze one narrowly defined contract and measure what it excludes.

## Review focus

| Real failure | Required outcome | Test owner |
| --- | --- | --- |
| Two rows use similar labels but different populations or units | Refuse scoring, state the reason and retain reading | T1 |
| Text extraction loses column alignment or repeats a row | One unambiguous cell per selected method and condition, otherwise refuse | T1 |
| A title, highlight or accessible label gives the answer away | No answer in the pre-choice document tree, speech or URL | T2 |
| A second PDF arrives while a slow first page is rendering | No stale labels, selections, timers, accessible text or marks | T2 |
| A different edition has the same filename, or the question changes | No score, no reuse of another edition's answer | T3 |

## T0 · Verify the execution boundary

- [ ] **T0a · Remote execution for T1–T4.** In Orca, open the existing remote Living Paper project. Confirm its identity from the configured remote workspace. Obtain the expected full Git commit SHA from the coordinator's Orca handoff. Fetch the pushed plan revision and record the full SHA from `git rev-parse HEAD` in the run manifest before any edits. Run `hostname`, `pwd`, `git status -sb`, `git rev-parse HEAD` and `node --version` in that remote workspace. Record only a redacted host class, revision and tool versions. Stop if the workspace is local, the remote identity is unconfirmed or the revision differs. Deterministic tasks need no GPU access.
- [ ] **T0b · Required only for T5.** Verify the expected GPU with `nvidia-smi --query-gpu=name,memory.free --format=csv,noheader`. If it is unavailable, skip T5. Verify the existing Pro6000 profile with a single synthetic instruction and check the exact returned nonce. Keep connection diagnostics apart from product test counts. If model access fails, do not substitute another provider. A reachable worker can still implement the deterministic frontend tasks.
- [ ] Check `node --test "tests/*.test.mjs"` and `node tools/build-site.mjs` on the frozen baseline. Capture exit codes, failures, skips and duration. Record missing tooling rather than installing software or changing shared services without authorization.
- [ ] Work in small commits. For each task first add its failing test, record the failure, implement the smallest change, rerun that test and inspect the diff. Stop publishing if any blocker below is unresolved.

## T1 · Compile a defensible question from a printed table

**Files.** Extend `public/core/story-evidence.js` and `public/core/reading.js`. Add `public/core/prediction.js` and `tests/prediction.test.mjs`. Reuse `public/ui/pdf.js` for page layouts. The existing film and published package formats stay unchanged.

- [ ] Start with a failing import and the base fixture. Test `compilePrediction(evidence, selection)`. It returns either `{ok:true, question, solution, anchors}` or `{ok:false, reason, examinedPages}`. Pass only `question` to the choice view. Keep `solution` and `anchors` private until reveal. Candidates carry page, table caption, heading, column index, row index, printed cell string and page-coordinate boxes. The question contains the two method labels, common condition, metric, unit, operation and options. The solution contains ordered normalized values, the answer and absolute gap. Use `digestOf` from `public/core/canonical.js` for versioned fingerprints.
- [ ] Preserve the original reader's first table for display. Collect a bounded list of additional candidate evidence independently. Process at most 32 pages, 8 tables per page, 32 rows and 9 columns per table. When more data exists, disclose sampling and reject a truncated candidate if duplicates cannot be excluded. Keep page numbers from the original PDF. Never treat ellipses, merged cells or missing headers as data.
- [ ] Require explicit method labels, metric direction, unit and shared evaluation context. Start with a small English dictionary covering error, MAE and signed mean error, with explicit units. Use the caption, headers and row keys together. Canonically order method labels. Prefer a complete Test pair over Training within the same dataset. Rank by evidence completeness then original page and table order. Do not optimize for the largest apparent difference. If multiple plausible readings conflict, abstain.
- [ ] Bind both values to the same row as their label and the correct column heading using text spans and layout boxes. A matching caption alone cannot pass. Two identical values on different lines need two distinct anchors. Keep the original row strings. Parse decimal mantissas and powers of ten with bounded precision, reject overflow and non-finite numbers. Compare exact decimals before formatting. Normalize percentage gaps to percentage points. A signed mean error can be numerically lower without being better.
- [ ] Refuse mixed units, missing denominators for ratios, different cohorts, unmatched time windows, uncertainty bounds presented as observations, clinical choices and causal counterfactuals from observational data. An unbounded formula can stay in the illustrative reader. Never sample arbitrary slider endpoints as reported values.
- [ ] Load all 24 fixture records. Generate PDFs independently of `target` and `expect`. Set the language metadata for the language fixture, and use a locked synthetic file for the encryption fixture. Route invitation cases to T3. Evaluate the first applicable `reasonPrecedence` code in the global list. Compare cohorts before declaring an absent pair. Do not classify incidental prose as a refusal if a valid, independent table exists.
- [ ] Run `node --test tests/prediction.test.mjs`. Require test pair → Kite by 0.5 kWh, training → Cedar by 0.4 kWh, reordered rows → identical labels and answer, moved page → new document digest, matching logic and page 9. For each negative fixture assert the reason at the candidate or invitation boundary and no scored UI. Test an entirely new pair of labels and decimal values generated at test time. Vary wording and layout for refusal cases too, including intervals, observational claims, clinical decisions and unsupported languages. Never dispatch by fixture name or PDF hash.

## T2 · Deliver the first prediction before any spoiler

**Files.** Add `public/ui/prediction.js` and `public/prediction.css`. Integrate at `public/ui/film.js`, `public/index.html`, `site/index.html` and `site/flight.js`. Add `e2e/prediction.mjs` using the existing static subpath harness pattern in `e2e/site.mjs`.

- [ ] Test an unseen synthetic selectable PDF in a fresh profile first. Show one question only when both anchors pass. The **Play sample** button retains the current bounce film. A distinct **Try a prediction** link uses a small, openly labeled synthetic PDF processed by the same production code as a dropped file. Keep the homepage's primary action **Open a PDF**.
- [ ] Implement `mountPrediction({root, session, candidate, onRead, signal})`. States are extracting → choosing → locked → revealed → source or new condition. A separate skipped state opens the reader without a score. The first decision precedes film autoplay, the PDF view, title, speech and film transcript. Never append hidden answer nodes. In the chooser render only reviewed metric and labels, not free-form captions. Strip answer-like text or decline ambiguous labels.
- [ ] Use native radio buttons, **Lock in my guess**, **Skip to source**, **See page N** and **Try another condition**. Disable locking until a choice is made. Make the first commit immutable within a round. Label a retry as practice. Users may still inspect their own PDF or code. This is a discussion prompt, never a secure assessment.
- [ ] Reveal a text comparison and a labeled chart from the same solution object. Both source rows flash once and remain highlighted when the original page opens. Use a consistent scale across conditions, a zero baseline and a diverging axis for signed values. No invented intermediate data. Respect the timing and reduced-motion requirements in the spec. Cancel pending work on dialog close, route change and file replacement.
- [ ] Exercise 320, 390, 768 and 1440 px widths with keyboard-only navigation, zoom, reduced motion and normal playback. Inspect screenshots before and after reveal. Verify no horizontal overflow and no clipped or unreachable call to action. The prompt, unit, comparison direction and button must be legible without hover.
- [ ] Run `node e2e/prediction.mjs`. Include an unmatched paper, image-only pages, invalid bytes, blocked storage, spoofed title and rapid file replacement. Assert `guided-reader`, `page-tour` or `file-error` according to the fixture fallback map. Check **Forget this file** after reload, including the PDF, derived caches and guesses. Keep unrelated works intact. Do not count them as successful predictions.

## T3 · Invite a second reader without sending the manuscript

**Files.** Add `public/core/prediction-invite.js`, `tests/prediction-invite.test.mjs`. Update `site/flight.js`, `public/ui/prediction.js` and `e2e/prediction.mjs`.

- [ ] Preview the outgoing fields, explain that a file fingerprint may identify a known paper and ask the reader to share only with permission. Never post or copy automatically. Generate a same-origin URL from the static base without previous query parameters. Reserve the fragment `#predict/1/<file-sha256>/<question-sha256>`. Both hashes are lowercase 64-character hex. No title, DOI, text, participant, page image, raw values or answer. Do not reuse the public Auckland query string.
- [ ] Hash the versioned canonical question including page, stable table and row keys, operation and parser version. Include no solution or prior answer. Offer invitations for the initial deterministic question only. If later supporting additional selections, add a versioned selector and verify it rather than silently sharing the wrong split.
- [ ] Require the recipient's own copy. Check the file digest before persistence, rebuild the question, compare the fingerprint, then request a fresh prediction. A different document, malformed or unsupported link, or changed extractor gets a clear recovery message. A digest is a consistency check, never a signature. No localStorage or IndexedDB answer reuse. Preserve subpath hosting and existing app hash routing.
- [ ] In separate browser profiles test matching copy, renamed identical copy, changed bytes under the same filename, stale version and changed fingerprint. Reject unexpected syntax and extra fields. Verify the clipboard fallback with clipboard permission denied. Intercept network requests in tests and fail if any document-derived data goes off-device or to an API.
- [ ] Run `node --test tests/prediction-invite.test.mjs` and `node e2e/prediction.mjs`. A second profile must be able to choose the opposite option, then derive the same observed values without seeing a prior guess.

## T4 · Freeze evidence for independent acceptance

- [ ] Run `node --test "tests/*.test.mjs"`, `node tools/build-site.mjs`, `node e2e/site.mjs`, `node e2e/prediction.mjs`, `node e2e/stories.mjs` and `node e2e/trader.mjs`. Repeat both static suites with `LP_BROWSER=msedge` where available. Use an installed browser only. If the remote worker lacks a channel, record that gap and use the separately authorized local test host for that browser only, on the same commit. Do not run paper-model inference there.
- [ ] Stage only sanitized evidence under `acceptance/predictions/<revision>/`. Include command, time, tool versions, code SHA, seed, case ID, expected and actual decision, page, value, unit, duration, failure reason, total counts and browser screenshots for the synthetic fixture. Keep original PDFs, user paths, connection data, tokens and private outputs out of commits. Include SHA-256 checksums for the evidence bundle.
- [ ] Freeze the implementation before drawing a separate 50-paper evaluation set from an authorized corpus. Stratify by subject, method, length, table quality and scan status. Reserve 15 or more genuinely eligible pairs, similar papers with opposite results, and explicit refusal tests. Have independent reviewers establish labels before the run. No overlap with development inputs. Do not substitute selected demos if access or permission is missing.
- [ ] Report valid generated questions / all papers, valid / generated, correct / eligible, correct refusals / required refusals, and p50/p95 latency by stratum. Count timeouts, drops, false refusals and parse errors. Publish raw denominators and 95% Wilson intervals for each proportion. Treat the 50-paper evaluation as a feasibility screen only. Expand the held-out sample to at least 40 eligible cases before judging pilot readiness. Freeze and report the expansion separately, with no retuning on either set. A zero denominator is unmeasured. Proposed pilot gates are 100% deterministic fixture agreement, at least 90% valid among generated questions, at least 80% of eligible cases answered correctly, all required refusals correct and zero fabricated anchors, private transmissions or silent unit errors. A missed gate blocks pilot claims. Human learning and willingness to pay remain separate tests.
- [ ] Give a fresh Opus 5.5 Extra high session the frozen diff, acceptance matrix, run logs and sanitized screenshots. Ask it to recompute the base example, independently trace the moved-page case and inspect a fresh mismatched file. For every requirement report PASS, FAIL or NOT RUN with an artifact reference. A missing run stays NOT RUN. Require separate verdicts for implementation, permission to invite pilot users and commercial evidence. Resolve blocking findings on Pro6000 and rerun affected tests before requesting re-review.

## T5 · Optional model-assisted expansion after deterministic acceptance

- [ ] With explicit consent, measure a single private Pro6000 worker on synthetic evidence. Set a conservative 22k total input target including instructions, leave output and protocol overhead within the 26k ceiling, and check actual tokenizer counts. Split by sections or evidence windows rather than cutting a row or definition in half. Reject over-budget work before scheduling. No public inference until an approved service path and scoped credentials exist.
- [ ] Restrict model output to candidate evidence IDs and allowed question types. Never accept model-authored executable code or unverified numbers. Require local anchor, unit and domain validation before rendering. Test qualitative categories separately from numeric comparisons. Keep metadata about which pages were examined. Reject missing or contradictory evidence and preserve the guide on timeout.
- [ ] Profile 1, 2, 4 and at most 6 concurrent synthetic requests only when the machine owner permits a load window. Record p50/p95, memory peak, failed requests and validation rate. Stop on resource pressure or impact to shared users. Six concurrent sessions remain a hypothesis. Do not stop shared model services for fault tests. Use an isolated failing stub.
- [ ] Re-run the frozen acceptance suite with the model path enabled and disabled. Obtain a separate Opus review before changing any public claim. A model outage must not disable existing deterministic reading.

## Pilot measurement after acceptance

- [ ] Before a pilot, test a separate voluntary local export against known aggregate counts and one-second histograms. Start the first-choice clock only when the question is interactive. Verify preview, cancel, empty bins, skipped questions, p95 and source-open denominators. Verify the two arms and two sessions, transfer-option counts including omissions, blind scoring, anonymous paper collection and suppression of small groups. Check that exports omit personal and document identifiers. Require the facilitator to confirm institutional requirements and explain that participation cannot affect grades. No outreach or data collection in T1–T5.

## Handoff record

The worker returns the code revision, the test manifest and any failed or skipped checks. A reviewer can reject a task independently. Ask a facilitator to run the pilot only after technical gates pass and the owner approves outreach. GitHub delivery of this plan has no effect on the published site.
