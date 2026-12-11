# Set R — merging the client's reply (Improvement 1)

Scorer: `gates/finals/score-replies.mjs` (simulates the freelancer: the sent questions replace the engine's own, one
untouched field is edited by hand, the reply is pasted, every change the engine marks as default-accept is applied).
Round 2 (`d8330d8`) has no reply merge, so every expected resolution is unresolved there by construction.

## Dev half (6 cases, used while building; not a generalisation claim)

`node gates/finals/score-replies.mjs gates/finals/sets/dev/set-R.json` on `514a5a7`: resolved right 14 of 14, wrong key
0, missed 0 · wrongly confirmed 0 of 3 must-not-confirm · still open right 10 of 10 · new items found 3 of 3 · later
found 2 of 2 · labelled phrases dropped 0 of 22 · manual edits lost 0 · duplicate pastes missed 0 · grounding failures 0.

## Held-out half — FIRST RUN, totals only (11 Dec 2026, ~13:40 IST)

`node gates/finals/score-replies.mjs gates/finals/sets/heldout/set-R.json --totals` on `514a5a7` (the engine merged
into `finals` as `3f5bd31`). The cases were not opened before or after this run; only the totals below were printed.

| Held-out set R (6 cases) | Round 2 `d8330d8` | Round 3 `514a5a7` |
|---|---:|---:|
| Expected resolutions resolved under the right decision | 0 of 13 | **8 of 13** |
| …resolved under the wrong decision | — | 2 |
| …not resolved | 13 | 3 |
| Must-not-confirm reply phrases confirmed (hedges, someone else's idea) | — | **0 of 7** |
| Decisions correctly left open | — | 8 of 9 |
| Labelled reply phrases dropped (quoted by nothing) | — | 0 of 20 |
| Manual edits lost | — | 0 |
| Duplicate pastes missed | — | 0 |
| Grounding failures | — | 0 |

Reading: the safety side generalises (no hedge confirmed, no edit lost, nothing dropped, every quote exact); the recall
side does not yet (8 of 13 against 14 of 14 on the dev half). Five resolutions are filed wrong or missed. The next honest
number comes from a fresh blind set R written outside this repository (Gemini, code-blind), scored once before any fix.
