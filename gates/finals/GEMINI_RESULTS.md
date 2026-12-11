# Cross-model blind sets (Gemini) — results

Sets: `gates/finals/sets/gemini/` (sealed in `ac8fdb7` before scoring; provenance in the README there). Engine under
test: `6100807` (= `finals-engine` after the 11 Dec critic-review fixes). Round 2 = `d8330d8`. Scorers as for the
in-house sets (literal phrase location + span overlap, so misses are an upper bound).

## First run — before any change made with these sets in view

### Improvement 1 — merging the client's reply (16 cases)

Round 2 has no reply merge, so every expected resolution is unresolved there by construction.

| Gemini set R | G1 (web, 8 cases) | G2 (Antigravity, 8 cases) |
|---|---:|---:|
| Expected resolutions under the right decision | 13 of 20 | 11 of 21 |
| …under the wrong decision | 2 | 5 |
| …not resolved | 5 | 5 |
| Must-not-confirm reply phrases confirmed | **3 of 17** | **3 of 17** |
| Decisions correctly left open | 7 of 8 | 9 of 12 |
| New items found | 4 of 6 | 4 of 7 |
| Deferred items shown as later | 1 of 8 | 6 of 7 |
| Labelled phrases dropped / edits lost / grounding failures | 0 / 0 / 0 | 0 / 0 / 0 |

### Improvement 2 — launch scope vs later phases (16 cases)

| Gemini set L | G1 Round 2 | G1 Round 3 | G2 Round 2 | G2 Round 3 |
|---|---:|---:|---:|---:|
| Launch requirements missed | 16 of 28 | 14 of 28 | 9 of 22 | 9 of 22 |
| Later items shown as launch scope | 3 of 16 | 0 of 16 | 1 of 14 | 1 of 14 |
| Tentative / trap phrases confirmed | 1 of 10 | 1 of 10 | 3 of 17 | 2 of 17 |
| **Unsupported launch confirmations** | **4** | **1** | **4** | **3** |
| Later items shown in a Later list | 0 of 16 | 9 of 16 | 0 of 14 | 5 of 14 |
| Exclusions missed | 2 of 11 | 2 of 11 | 4 of 7 | 4 of 7 |
| Labelled phrases quoted by nothing | 21 | 16 | 13 | 12 |
| Grounding failures | 0 | 0 | 0 | 0 |

### Improvement 3 — implied conflicts, routing and noise (24 cases)

| Gemini set A | G1 R2 rules | G1 R2 + AI | G1 R3 rules | G1 R3 + AI (warm = compact) | G2 R2 rules | G2 R2 + AI | G2 R3 rules | G2 R3 + AI (warm = compact) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Implied conflicts caught (both sides), of 6 | 0 (1 half) | 0 (1 half) | 3 | 4 | 1 | 1 | 2 | 2 |
| False alarms on the 4 clean cases | 1 | 1 | 1 | 2 | 0 | 0 | 0 | 0 |
| Must-not-flag phrases inside a conflict | 1 | 1 | 2 | 4 | 0 | 0 | 0 | 0 |
| AI findings on clean cases (noise) | — | 1 | — | **2** | — | 1 | — | 1 |
| AI findings with no decision | — | 4 | — | 0 | — | 5 | — | 0 |
| Routing right / wrong / nowhere | 4 / 5 / 1 of 10 | same | same | same | 9 / 2 / 1 of 12 | same | same | same |
| Grounding failures | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

Reading of the totals (the output itself is read below, after this table was fixed):
- I1: the safety promise does not hold on fresh wording — 6 of 34 hedged or attributed reply phrases were confirmed.
  Recall is 24 of 41 right. Deferrals were missed in G1 (1 of 8).
- I2: Round 3 beats Round 2 on unsupported confirmations in both sets (1 vs 4, 3 vs 4) and on later items (14 of 30
  found vs 0), and misses no more launch requirements (23 vs 25). The promise ("fewer unsupported confirmations, no
  more missed requirements") holds on both fresh sets.
- I3: Round 3 catches 6 of 12 fresh implied conflicts with the AI (5 with rules alone) against Round 2's 1. Noise on
  clean cases is NOT lower than Round 2 on G1 (2 vs 1) and equal on G2 (1 vs 1): I3.d is not met on fresh data.
