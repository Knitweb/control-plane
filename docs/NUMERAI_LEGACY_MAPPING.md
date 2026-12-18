# Numerai Signals legacy-backlog mapping

Human-readable summary of `mappings/numerai_signal-legacy.json` (#12). Machine-readable data,
categories and evidence links live in that file; this page only summarizes it.

## What this is

A cross-check of `febuz/numerai_signal` issues 1-18 (the pre-migration Numerai Signals + Crypto
top-10 backlog) against `febuz/numerai-crypto-signals` (the current pipeline repository), so that
only evidenced, still-open gaps remain worth tracking.

## Counts (18 legacy issues)

| Category | Count | Meaning |
| --- | ---: | --- |
| `superseded` | 8 | Covered by a component of the current pipeline. |
| `stale` | 1 | The premise no longer holds (time-bound fact resolved itself). |
| `duplicate` | 2 | Subsumed by another backlog already worked through. |
| `rejected` | 2 | Investigated; the evidence came back negative or the search space is exhausted. |
| `active` | 5 | Open gap, no superseding work found. Stays open. |

Every count, and every issue's category, state and evidence link, is machine-checked against the
live GitHub issue state by `scripts/verify-backlog-mapping.sh mappings/numerai_signal-legacy.json`
and by `src/test/mapping.test.ts` (`npm test`).

## Live submission path

Confirmed unchanged by this mapping: `febuz/numerai-crypto-signals` is the only live submission
path. `febuz/numerai_signal`'s one workflow (`python-package.yml`) triggers only on `push`/
`pull_request` to `main` — no schedule, no secrets, no submission step, 0 recorded runs. See
`mappings/numerai_signal-legacy.json` → `live_submission_path` for the checked claim. This mapping
did not inspect the host crontab that actually fires the daily submission (outside what `gh` can
read); the pipeline repository's own commit history documents that cron line (a guard added after
it briefly went missing) as the thing that runs the daily probe, scheduled Tue-Sat.

## Active gaps: tracking issues opened

Each `active` entry below got exactly one tracking issue in the current pipeline repo
(`febuz/numerai-crypto-signals`), so the gap isn't silently dropped. No legacy issue was closed by
this work — that decision is left to the repository owner.

| Legacy issue | Title | Tracking issue |
| --- | --- | --- |
| [`febuz/numerai_signal#7`](https://github.com/febuz/numerai_signal/issues/7) | Signals neutralization and originality optimizer | [`febuz/numerai-crypto-signals#16`](https://github.com/febuz/numerai-crypto-signals/issues/16) |
| [`febuz/numerai_signal#13`](https://github.com/febuz/numerai_signal/issues/13) | Tech-vs-mining sector specialist with Knitweb/LightRAG knowledge graph | [`febuz/numerai-crypto-signals#17`](https://github.com/febuz/numerai-crypto-signals/issues/17) |
| [`febuz/numerai_signal#15`](https://github.com/febuz/numerai_signal/issues/15) | Arrow XGBoost plus PyCaret and AutoGluon benchmark matrix | [`febuz/numerai-crypto-signals#18`](https://github.com/febuz/numerai-crypto-signals/issues/18) |
| [`febuz/numerai_signal#16`](https://github.com/febuz/numerai_signal/issues/16) | Expectation model and classifier for best Signals model selection | [`febuz/numerai-crypto-signals#19`](https://github.com/febuz/numerai-crypto-signals/issues/19) |
| [`febuz/numerai_signal#17`](https://github.com/febuz/numerai_signal/issues/17) | Alpha factor library and leakage-safe risk controls for Signals | [`febuz/numerai-crypto-signals#20`](https://github.com/febuz/numerai-crypto-signals/issues/20) |

Note on scope for #15/#16/#17: the current pipeline has crypto-scoped or lighter-weight relatives
of these asks (an AutoML-vs-champion harness for *crypto* only, a single-challenger gated
promotion script, factor-neutral scoring) — none of them is the Signals-scoped deliverable the
legacy issue describes, so the gap stands. Detail is in each tracking issue, not repeated here
(`febuz/numerai-crypto-signals` is private; this repository is public).

## What this mapping does not do

- It does not close any of the 18 legacy issues. That stays the repository owner's call, since
  several closures (e.g. #4, #12) rest on internal research evidence rather than official Numerai
  round-resolution data — the only evidence this task's guardrail accepts for a performance claim.
- It does not change any code in `febuz/numerai_signal` or `febuz/numerai-crypto-signals`, and it
  does not touch the daily submission pipeline.
