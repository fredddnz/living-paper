# Living Paper | Predict a finding

**Decision record · 15 December 2026 · Proposed, pending implementation and independent acceptance**

Codex and Claude Code Opus 5.5 (Extra high) jointly scoped this release. The existing browser build can open a PDF, extract selected passages across up to 32 pages, show tables and evaluate some expressions. The curated battery experiment already supports independent replay. The new path below extends the experience for unfamiliar papers. No accuracy, willingness to pay or performance claim has been established for it.

## A reader's first minute

Imagine a paper comparing two forecasting methods. One has a lower error on the training data. Does it also have a lower error on the held-out days? The reader chooses before seeing the numbers. Two marks move from a common origin to the paper's actual values. The reader can see the original row, change the split to another reported split and learn whether the ranking survives. The action, labels and motion all depend on this paper.

| Target time for a supported short PDF | Screen and reader action | Evidence requirement |
| --- | --- | --- |
| Before indexing finishes | **Open a PDF** or **Play sample**. Show “Reading on this device” and progress. Let the visitor cancel. | No PDF bytes, names, passages or model requests leave the browser in local mode. Explain persistent local storage before selection. |
| 0–15 s | **Which has the lower test error?** Show two methods, metric, unit and shared condition. Offer A, B, Same and **Skip to source**. | No direction words, results, highlights, title spoilers or source thumbnails visible or exposed to assistive technology before the decision. |
| 15–25 s | **Lock in my guess** reveals the result and **See page 6**. Draw bars from zero, label values and show the exact difference in the original unit. | Reveal only after validation. Distinguish “The authors report” from “Calculated from the printed equation.” |
| 25–30 s | **Try another condition** offers only a real second split, if available. **Ask a classmate** previews exactly what would be shared. | Preserve a tie. Avoid claiming a general winner, significance or causal effect. |
| 30–60 s | A second reader opens the invitation in a clean browser and selects their own matching PDF. The question is rebuilt and answered independently. | No PDF in the invitation. No original guess, hidden answer, cached result or author identity needed. |

The first-minute clock starts when indexing ends and the question is interactive. Measure file selection to that moment separately. Time to first choice ends at the first option selection. Report skips and unanswered prompts separately. The program must not rush the reader. Pause at the prediction. The reader can always start the original guided reading. No fake delays or simulated progress.

## Which papers get which experience?

1. **Reported comparison.** Prefer two explicitly comparable rows from one table with a common metric, unit, cohort, time window and split. A second condition must have its own complete pair. Let the reader switch between measured conditions. A range, an interval, an isolated score or two percentages from different populations cannot establish a contest.
2. **Equation scoring is deferred beyond v1.** If a supported expression has explicit units, variable meanings and a supported domain, offer two evidenced input settings. Recompute both with the existing evaluator. A graph can illustrate the printed function. Arbitrary default slider bounds and mismatched table rows must never count as evidence. The equation slide in the existing reader remains available with its own disclosure.
3. **Qualitative study.** In a later opt-in extraction phase, hide the authors' category for a case and let readers match it to one of two explicitly defined categories. Reveal the case, definition and any qualification with page anchors. No vote weighting by quotation frequency, invented categories, causal score or factual verdict on subjective labels.
4. **Insufficient evidence.** “We couldn't verify a comparison on the pages examined. Read the paper instead.” Use `guided-reader` for readable text, `page-tour` for images or unsupported languages, and `file-error` for locked, corrupt or mismatched files and invalid invitations. Include a reason and the examined page numbers. Image-only files, unsupported languages, broken text layers, clinical decisions, missing denominators and incompatible units must not silently become scored tasks. Locked and corrupt files receive a recoverable error.

## Design and accessibility

Retain the paper crane, ink background and the existing reader. Use one task at a time with an explicit way back. On desktop place the question to the left and a neutral, non-revealing plot to the right. On a phone put the decision above the plot. After reveal, replace the neutral plot with labeled marks and move the original evidence into view on request. On a second condition preserve a shared scale across both pairs. Use a diverging axis for signed values. Use the same units in labels, accessible summaries and tooltips.

A reveal should take 350–650 ms. No animation implies missing measurements. Respect reduced motion, keyboard navigation, visible focus, 44 px targets and screen readers. Provide a text equivalent with values and page. **Forget this file** must clear local PDF data, derived caches and guesses for this file, leaving unrelated works intact. Navigation, switching tabs, going back, changing files and dismissing the dialog must cancel stale timers and page renders.

## Why start with a journal club?

The testable commercial hypothesis is that a graduate methods instructor or a journal-club lead will pay for repeatable discussion preparation. Their first useful outcome is a defensible question from their own assigned reading. Free individual prediction leads into instructor review. A later instructor edition can suggest up to three validated questions, let the instructor approve one and collect voluntary anonymous counts. Recheck evidence after any edit. Never silently change a reviewed question. Keep class aggregation, accounts, billing and public model access out of the initial release.

Run a voluntary two-session pilot with one facilitator and 15–40 participants after acceptance. Compare the existing guide and the question-first experience with balanced paper assignment, the same time budget and distinct unseen transfer questions. Score transfer blind to group. Follow institutional ethics requirements. Participation has no impact on grades. Use a voluntary, previewable local export after the session. Group counts and one-second time histograms by `arm` (guide or prediction) and `session` (1 or 2). For each numbered transfer item tally every option and omission, then apply the frozen key before unblinding the arms. Omit identifiers, free text, exact timestamps, filenames and fingerprints. Treat individual exports as potentially identifying. Use unsigned, unmarked printed tally slips in a shared opaque ballot box, mix them before counting, and retain only pooled counts. Suppress groups below five. Never require emailed exports or signed-in submissions. Estimate median and p95 from the cumulative bins. The facilitator records invitations and voluntary responses separately. No background tracking or collection of manuscripts.

| Measure | Denominator | Decision to make |
| --- | --- | --- |
| Time to first choice, median and p95 | All prompts with a choice, report skips, abandonment and extraction failures separately | Remove steps if the median exceeds 15 seconds after the question becomes interactive |
| Answer completion | All eligible questions shown, including skips | Investigate abandoned prompts before adding more motion |
| Source inspection | All reveals | Test whether at least 60% open the original evidence |
| Independent re-answer | Consenting invitation recipients who open a link | Count mismatched documents and abandonments separately |
| Transfer accuracy | All assigned transfer questions, omissions included | Compare against the guide and publish raw counts and uncertainty |
| Facilitator reuse and purchase intent | All invited facilitators | Ask for a second real session and a paid pilot decision. Record a refusal as a refusal. |

One class offers directional evidence only. Do not advertise conversion, retention or pricing until measured. For a larger pilot, repeat across independent courses and include facilitators who decline.

## Delivery boundaries

The implementation owner is the Pro6000 worker reached through Orca. Codex coordinates the plan, repository integration and evidence. A fresh Claude Code Opus 5.5 Extra high session reviews the final diff and acceptance evidence. Manual plan review and passing baseline tests do not establish that the new engine works.

The public static build must remain useful without a GPU. Its deterministic reader runs on the visitor's device. Any optional paper model inference runs on Pro6000 only, with separate consent and approved connectivity. Never call another model as failover. Private SSH details, workstation paths, secrets and unpublished documents stay out of public artifacts.

[Implementation plan](../plans/2026-12-15-paper-predictions.md) · [Synthetic acceptance cases](prediction-cases.v1.json)
