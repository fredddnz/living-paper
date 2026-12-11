# Create a comparison from papers

Use Node.js 24 or later. From the repository root, run:

```sh
npm ci
npm run build:site
npm run start:author
```

Open [Create from papers](http://127.0.0.1:4186/app.html#/create). The loopback service starts with drafting offline when model authentication is unavailable. You can play an example, import a comparison work and rerun its calculation locally.

## What the reader controls

Choose 1–10 English PDFs and review the excerpts before selecting **Create private draft**. The browser samples up to 32 pages per paper and previews the first 1,250 characters of each selected page. **Send full PDF temporarily** applies to one paper. The input limit is 24 MiB per file and 32 MiB across files sent in full. A private receipt in the tab survives a reload. **Publish work** creates a separate edition URL.

Predict a result, remove or restore a source, and export a challenge under a self-declared display name. Importing the file checks its digest and independently runs the recorded rule. Attaching the original additionally checks its SHA-256, page and quote. Scan-derived anchors require visual review. A work contains the selected evidence and source titles, so review it before sharing.

The numerical rule subtracts the second observed proportion from the first and returns percentage points. Both text-layer quotes must ground counts for matching outcomes, directions, denominator bases, populations, arms and time windows, and name distinct cohorts. The difference describes the two observations. An eligible shared outcome can yield a side-by-side comparison. With insufficient evidence the reader reports no verified link.

## Private service

The adapter uses `qwen3.8-flash-next` on the loopback vLLM endpoint. Provision the service's own credential file through `LIVING_PAPER_MODEL_KEY_FILE`. The backend tokenizes the same messages sent to the model. It permits up to 18,000 input tokens, reserves 3,000 output tokens and a 1,000-token margin within a 22,000-token budget. Current output requests are capped at 1,400 tokens. One inference runs at a time. The operator reports a 26,000-token profile ceiling. Six concurrent sessions have not been benchmarked.

Set `LIVING_PAPER_JOB_DIR` outside the static build. For full PDF parsing, set `LIVING_PAPER_LANDRUN` to the installed executable. The Linux user service needs systemd, Landlock, Poppler and an optional Tesseract installation under `LIVING_PAPER_OCR_ROOT`. The parser uses a restricted filesystem, blocked socket creation, and CPU time, memory and output limits. Scans use English OCR on up to four otherwise empty pages.

Use the same `LIVING_PAPER_ORIGINALS_DIR` in the author service and the cleanup service. The private deployment keeps originals in the user's runtime directory. Successful processing and cancellation remove them early. A separate user timer invokes `node server/expire-private.mjs` every ten minutes and expires private jobs at 23 hours. Published work files live separately. On systems where the user manager ends at logout, runtime originals disappear and an interrupted full-PDF job can require resubmission.

Public drafting needs an approved same-origin HTTPS reverse proxy and its exact `LIVING_PAPER_PUBLIC_ORIGIN`. The current deployment has private SSH access. The public site still serves the battery demo. Credentials and private job storage belong outside the web root.

### Run under the Linux user manager

The [user unit templates](../server/units/) include the loopback author service and an independent cleanup timer. Point both services at the same installed checkout. This keeps the running adapter, parser configuration and expiry policy on the release that was tested. Use the same private state and runtime-originals paths in both units. Use a Node 24 executable and set the parser paths for that installation in the private operator environment file. Copy the three units to the user's systemd unit directory, then run:

```sh
systemctl --user daemon-reload
systemctl --user enable --now living-paper-author.service living-paper-expire.timer
systemctl --user start living-paper-expire.service
systemctl --user is-active living-paper-author.service living-paper-expire.timer
```

A user manager that stops on logout also stops private authoring. Check the host's user-service policy before scheduling unattended work.

## Run the checks

```sh
npm test
npm run build:site
npm run e2e:author -- --channel=chrome
npm run e2e:author -- --channel=msedge
```

The browser suite uses synthetic device papers and a deterministic extractor. Set `LP_EVIDENCE` to retain its screenshots and exported works. The results from three real papers and the scope of human validation are documented in the [acceptance record](../acceptance/public-author/README.md).
