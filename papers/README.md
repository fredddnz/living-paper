# Papers kept on this computer

Nothing in this folder is served to a browser as a file, and nothing in it is copied into a work file. A work
records only the SHA-256 digest of its paper, short excerpts and page numbers; readers bring their own PDF.

## `local/`: PDFs you downloaded yourself

| File | What it is | Where it comes from |
| --- | --- | --- |
| `local/networks-book-ch08.pdf` | Chapter 8 of *Networks, Crowds, and Markets* by David Easley and Jon Kleinberg, the preprint the authors publish. The traffic sample is tied to this file. | <https://www.cs.cornell.edu/home/kleinber/networks-book/networks-book-ch08.pdf> |

The chapter belongs to its authors and publisher. It is here for local use with the traffic sample and must not
be redistributed with the application. The original teaching PDFs supplied for redistribution are the
[ball note](../samples/bounce-note.pdf) and the [processor note](../e2e/fixtures/mini-paper.pdf).

## `inbox/`: papers waiting for a coding agent

When a reader chooses **Hand it to my coding agent** on the instant read of a PDF, the server writes four files
here, all named after the paper and the start of its digest:

| File | Content |
| --- | --- |
| `<name>.pdf` | the PDF itself |
| `<name>.pages.txt` | the text of every page, each starting with `[[Page n]]` |
| `<name>.kit.md` | the drafting instructions and the JSON schema of a draft |
| `<name>.request.md` | three sentences for the agent: what to read, what to write and where |

The agent (Claude Code, Codex or any agent that can read files in this project) writes `<name>.draft.json`.
The page in the browser checks for that file every three seconds and opens the show as soon as it is there.
The folder can be moved with the environment variable `LIVING_PAPER_INBOX`. Its contents are local working
files: delete them whenever you like.

## `living/`: living versions kept with the project

Drafts written by a coding agent from real papers and checked against their PDFs. `index.json` lists each one
with the SHA-256 of the PDF it belongs to. When a reader opens exactly that PDF, the instant read offers the
living version at once. The PDFs themselves are not here.

| Draft | Paper | Mode | Checked |
| --- | --- | --- | --- |
| `julch-2016-lcos.draft.json` | Verena Jülch (2016), *Comparison of electricity storage options using levelized cost of storage (LCOS) method*, Applied Energy 183 | reported results for six technologies | 5 of 5 quotes found on their pages; every registered number reproduces |
| `kapoor-2023-nz-price-forecasting.draft.json` | Gaurav Kapoor and Nuttanan Wichitaksorn (2023), *Electricity price forecasting in New Zealand*, Applied Energy 347 (open access, CC BY) | reported results for six forecasting models | 4 of 4 quotes found; every registered number reproduces |
| `miseta-2022-storage-trading.draft.json` | Tamás Miseta, Attila Fodor and Ágnes Vathy-Fogarassy (2022), *Energy trading strategy for storage-based renewable power plants*, Energy 250 (open access, CC BY) | reported results for one system in three ways of trading | 5 of 5 quotes found; every registered number reproduces |

The drafts were written by Claude Code acting as the coding agent, from the text of the PDFs, and have not
been reviewed by the papers' authors. The papers belong to their authors and publishers; the drafts carry only
short excerpts, page numbers and printed values. The folder can be moved with `LIVING_PAPER_LIBRARY`.

In the Miseta draft, two readings are the work author's and are marked as assumptions: "EUR/1000" is read as
thousandths of a euro (A4), and the daily profits of the 3 kW system are worked out from three printed values
(A5).

## `machines/`: paper machines

A paper machine joins several living versions into one chain that answers a question none of them answers
alone (see "Join several papers" in the main README). Each file is `<id>.machine.json`; the server lists them
at `/api/machines` and serves one with the drafts of its parts at `/api/machines/<id>`. The folder can be moved
with `LIVING_PAPER_MACHINES`.

| Machine | Papers | Checked |
| --- | --- | --- |
| `forecast-battery.machine.json` | Kapoor & Wichitaksorn 2023, Miseta et al. 2022, Jülch 2016 (each through its living version above), and Ghiassi-Farrokhfal et al. 2015 (a quoted second opinion, no living version) | its 7 promised numbers reproduce; its 7 own quotes are found on their pages in the four PDFs |

The machine was written by Claude Code from the four papers. Its three joints between papers are assumptions
of the machine, not findings of any paper, and it has not been reviewed by the papers' authors or a domain
expert.
