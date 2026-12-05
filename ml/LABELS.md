# Clause labels (answer key for the on-device AI layer)

Written 5 Dec 2026 by Claude (Opus 5.5) inside the Round 2 window. Owner: Claude. Used by the Phase 1 benchmark to score clause-role and decision routing.

## Files

- `ml/gold/clauses.jsonl`: 124 clauses from `gates/engine-repair/unseen-set-1.json` and `unseen-set-2.json`, one JSON object per line. Clause boundaries are the engine's own (`review.clauses`), so `text === request.slice(start, end)`.
- `gates/neural-ensemble/locked-set-3.json`: 12 fresh requests for the final run only. See the lock rule below.

## Fields

| Field | Values | Meaning |
|---|---|---|
| `role` | `request`, `exclusion`, `tentative`, `context`, `question`, `other` | What the clause does. `other` = greeting, sign-off, filler ("Fine", "just FYI"). The engine's `unresolved` compares as `other`. |
| `decisions` | any of the 12 `DecisionKey`s, or `[]` | Which decisions the clause speaks to. Multi-label. Exclusions carry `exclusions` only. |
| `facet` | `requirement`, `responsibility`, `acceptance`, `constraint`, `none` | Same meaning as `FindingFacet`. A supply date ("Rahul will send logo by 12 Jan") is `responsibility` and never `deadline`. |
| `mixed` | true/false | The clause does two jobs (for example an exclusion plus a reference). Score the primary `role`; report mixed clauses separately. |
| `rulesRole` | engine output at labelling time | For reference only. Not an answer. |

## Labelling rules

- A hedge anywhere in the clause ("maybe", "might", "not sure", "would be nice", "if it's not a hassle") makes it `tentative`, even with a known noun.
- A competing value from a second speaker ("I thought 30 April") is `tentative` for that decision; the decision must end Unclear.
- Questions to the freelancer are `question`; questions from the freelancer get `decisions: []`.
- Current state and references ("our old site", "attached for reference", "Level 7 is the difficulty reference") are `context`, even when they carry numbers.

## Honest limits

- Labelled by Claude, not by a person. A person should spot-check 30 lines before the numbers go into EVIDENCE.md.
- Both unseen sets were already used to fix the rules, so the rules will look better on them (90% role agreement at labelling time) than on new text.

## Lock rule for set 3

Nobody tunes rules, prompts or thresholds against `locked-set-3.json`. Open it only for the final scored run, and record that run's commit hash. Claude wrote it after reading the engine; a set written by a person who has not seen the code is still the stronger test.
