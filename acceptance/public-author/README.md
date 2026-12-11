# Living Paper Multi-Paper Authoring — Acceptance Record

On 11 December 2026, New Zealand time, the Pro6000 owner profile ran `qwen3.8-flash-next` on public research excerpts. Separate browser tests used a deterministic extractor so the expected numerical answer was known.

## Papers and Source Anchors

The following ACL Anthology papers supplied short observations.

- [P02-1040 p1](https://aclanthology.org/P02-1040/) (page 1)
- [W18-6319 p2](https://aclanthology.org/W18-6319/) (page 2)
- [W15-3049 p1](https://aclanthology.org/W15-3049/) (page 1)

The portable work carries short page quotations and SHA-256 digests of the originals. Chrome verified all three when the original PDFs were attached again. The submitted papers can be obtained from the publisher links above.

The third paper needed a second model call after the first quotation failed the exact-page check. None of the selected pairs supplied compatible evidence for the numerical rule. This finding concerns those passages. [Real three-paper work](../../public/examples/translation-metrics.lpaper.json)

## Controlled Synthetic Evaluation

Alder reported 81 of 120 devices passing and Birch reported 33 of 60. Subtracting 55% from 67.5% gave +12.5 percentage points. The rainfall paper supplied no device observations. Removing Birch withheld the numerical result.

A fresh offline reader imports the [signed withdrawal](withdrawn-challenge.lpaper.json), restores the withdrawn paper, recomputes the +12.5 result, and checks the attached files. The reader finds the quoted page in the correct original and rejects a different original.

A [teaching edition](../../public/examples/device-comparison.lpaper.json) with accompanying [teaching PDFs](teaching-pdfs/) supports classroom walkthroughs.

![Comparison reader](reader.png)

## Browser Conformance (Chrome and Edge)

In both browsers, the reader highlighted the cited page, uploaded one full file alongside one excerpt-only paper, cancelled a private job after reloading, and opened an explicitly published edition. The 390 px keyboard and reduced-motion checks passed. Both runs recorded zero page errors.

- [Chrome](chrome.json)
- [Edge](edge.json)

The original independent-reader relay passed all 204 checks per browser. The battery trader passed all 20 per browser. The prepared research machine passed seven checks per browser. Its optional four-original-PDF shelf test was skipped.

## Service Boundaries

The Linux local-only service reports `online: false` without a dedicated service credential and has no approved public HTTPS endpoint. The full private upload service is not public.

## Remaining evaluation

The 18-set blinded study with human readers, six-session load test and paid pilot remain open. This release provides software and reproducibility evidence for those evaluations.

## Full Results

[Full results](results.json) · [Source checks](source-anchors.json)
