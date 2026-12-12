# A6 and A7: fresh implied-conflict sets, first runs and fixes

Written 12 Dec 2026, 22:10 IST, by Claude. Final engine commit `d00c28a` on `claude/finals-repair` (pushed as `finals-engine`).

## Why these sets exist

Set A4 (sealed in `49dd126`) caught 0 of 24 implied conflicts on its first run on every build ([A4_RESULTS.md](A4_RESULTS.md)). Codex's A25 repairs then caught 24 of 24 on A4 and 10 of 10 on A5, but both sets had shaped those repairs. Codex's own A5 first run on `1d5458e` had caught 0 of 10 (rules, compact and warm alike; 1 false alarm; logs in Codex's worktree, `coordination/1d5458e-A5-*.log`). A6 and A7 measure whether the repairs reach requests nobody tuned for.

## How the sets were made

- Two fresh writers (separate agents) with no access to the repository, code, reports, earlier sets or the web. Each got only the product promise and the set specification.
- Each set has 20 requests: 10 implied conflicts, two from each area (timing or order; data or material availability; privacy, consent or access; quantities and budget arithmetic; operational, technical or platform), and 10 consistent near-misses. Labels were written with each request: one conflict pair, plus must-not-flag phrases. Every phrase occurs exactly once in its request and runs 4 to 14 words.
- Both sets were sealed before any run, and their structure was checked without reading the cases.
  - [set-A6.json](sets/extra/set-A6.json): SHA-256 `272f74dd…3d46`, sealed in `96df95f` (21:38 IST).
  - [set-A7.json](sets/extra/set-A7.json): SHA-256 `135414de…aed1`, sealed in `3d69a14` (21:55 IST), before any A7 run.

## How they were scored

- The unmodified [scorer](score-ai.mjs) is identical from `ce7bda5` to `d00c28a`. It ran once per build and profile, and each run checked the dataset hash before and after.
- Environment: Windows x64, Node 24.20.0, local inference only, with no cloud provider and no phone. Compact uses MiniLM and DeBERTa; warm also loads the question-answering model.
- Matching is literal, so the miss counts are an upper bound.

Builds: `ce7bda5` is `finals`, the source of the shared preview. `1d5458e` is Codex's last commit. `630d1e8` is Codex's uncommitted A25 work, committed as found. `09c6f25` adds two precision fixes. `08cbfee` adds the A6 fixes.

## First runs: never seen by any build

**A6** (21:46 to 21:47 IST):

| Build | Caught, rules / compact / warm | Half | False alarms, 10 clean | Must-not-flag phrases flagged | AI-added on clean, compact / warm |
|---|---|---|---|---|---|
| `ce7bda5` | 0/10 · 0/10 · 0/10 | 1 | 3 | 3 of 26 | 4 / 5 |
| `1d5458e` | 0/10 · 0/10 · 0/10 | 1 | 3 | 3 of 26 | 4 / 5 |
| `630d1e8` | 0/10 · 0/10 · 0/10 | 1 | 2 | 2 of 26 | 4 / 5 |
| `09c6f25` | 0/10 · 0/10 · 0/10 | 1 | 2 | 2 of 26 | 4 / 5 |

**A7** (21:59 to 22:00 IST):

| Build | Caught, rules / compact / warm | Half | False alarms, 10 clean | Must-not-flag phrases flagged | AI-added on clean, compact / warm |
|---|---|---|---|---|---|
| `ce7bda5` | 0/10 · 0/10 · 0/10 | 1 | 1 | 3 of 21 | 3 / 4 |
| `09c6f25` | 0/10 · 0/10 · 0/10 | 1 | 1 | 3 of 21 | 3 / 4 |
| `630d1e8` | 0/10 · 0/10 · 0/10 | 1 | 1 | 3 of 21 | 3 / 4 |
| `08cbfee` | 0/10 · 0/10 · 0/10 | 1 | 1 | 3 of 21 | 3 / 4 |

No build or profile caught any of the 20 new conflicts on its first run. Grounding failures were 0 in every run.

## After fixes, so no longer unseen (rules, `d00c28a`)

| Set | Caught | False alarms | Must-not-flag phrases flagged |
|---|---|---|---|
| A3 | 6/6 | 0 | 0 of 115 |
| A4 | 24/24 | 0 | 0 of 53 |
| A5 | 10/10 | 0 | 0 of 23 |
| A6 | 1/10, 1 half | 0 (was 3 on `ce7bda5`) | 0 of 26 (was 3) |
| A7 | 1/10, 1 half | 0 (was 1) | 0 of 21 (was 3) |

A separate probe of 30 ordinary requests written for this check (not part of any set) raised 2 false alarms on `ce7bda5` and 0 on `d00c28a`.

## The fixes

Each fix works at the pattern level. Each got tests that were seen failing first, plus guards for the case it must not break.

- `630d1e8` commits Codex's uncommitted A25 rules exactly as found.
- `823d89f`: "on site" is a place, and somebody else's site is not the website to build (A5 qa-009, qa-010).
- `09c6f25`: a cap on one cost line ("Printing is capped at ₹10,000") is not a second project budget.
- `1f9de1d`: a price per episode, lesson, article or listing is a rate (a6-007).
- `8f89e20`: material "from us" by a date is a handoff, not a deadline (a6-006).
- `08cbfee` and `d00c28a`: a new rule checks a count of work items times its unit rate against the total, ceilings included (a6-008, a7-009).
- `33066a6`: page counts for parts of a stated total are not competing totals (a7-011).

## Still missed, read from the outputs

- **A6:**
  - an income chart from a survey that never asked about income;
  - a wedding reel due a week before the wedding;
  - confirmation calls at any hour from a receptionist who works 9 to 5;
  - product margins from purchase costs the client will not share;
  - a promotional newsletter to people who opted out;
  - live server stock in places with no network;
  - 9 case studies of about 250 words on 4 pages of about 350 words;
  - HR-only records in a sheet open to 40 supervisors;
  - sign-off due before the content arrives, caught only by half.
- **A7:**
  - trainer names before the rosters exist;
  - the client's own photos when none exist;
  - WhatsApp reminders without consent;
  - real-time availability from a nightly export with no API;
  - a video due before the event it shows;
  - 60 recipes at 2 pages each against a 40-page cap;
  - six months of data when logging began in December, caught only by half;
  - DNS changes without a login that can be shared;
  - a Friday install by the one person who is never in on Fridays.

## What this shows

- The rules and the on-device NLI catch an implied conflict only in a shape someone has already written down. On four fresh sets in a row the first-run number was 0 on every build and profile: A4 0 of 24, A5, A6 and A7 0 of 10 each.
- Each repair moves its own set to full marks and the next unseen set stays at 0. More rules will not change that.
- Precision did improve. False alarms on the fresh clean requests dropped to 0, and no earlier set regressed.
- Catching unseen implied conflicts needs reasoning about dates, quantities and what each thing depends on. One option is a cloud check through the existing gateway. It would propose a possible conflict only with two exact quotes from the request and one question, as Unclear and never Confirmed. It would be measured on a new sealed set before any claim is made. The alternative is to declare the limit (KF-52).

## Reproduce

```
node gates/finals/score-ai.mjs gates/finals/sets/extra/set-A6.json --verbose
node gates/finals/score-ai.mjs gates/finals/sets/extra/set-A6.json --verbose --ai --compact
node gates/finals/score-ai.mjs gates/finals/sets/extra/set-A6.json --verbose --ai
```

Do the same for `set-A7.json`. The per-run logs and the runner scripts are in the ignored `coordination/finals/claude-run/` folder on the laptop.
