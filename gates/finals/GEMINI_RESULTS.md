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

## After fixes — no longer unseen (11 Dec, `6a6b370`)

These sets were read back after the first run, so the numbers below show the fixes working on the wording that
exposed them. They are **not** a generalisation claim; only the first run above is. Fixes went in at pattern level,
each written as a failing test first in new wording (`reply-l8.test.ts`, `r3-l9-patterns.test.ts`,
`r3-l10-hedges.test.ts`, `reply-l10.test.ts`, `dependencies.test.ts`). Same scorers, same sets, unchanged.

### Improvement 1 — merging the client's reply

| Gemini set R | G1 first run | G1 after | G2 first run | G2 after |
|---|---:|---:|---:|---:|
| Expected resolutions under the right decision | 13 of 20 | **15 of 20** | 11 of 21 | **14 of 21** |
| …under the wrong decision / not resolved | 2 / 5 | 2 / 3 | 5 / 5 | 3 / 4 |
| Must-not-confirm reply phrases confirmed | 3 of 17 | **1 of 17** | 3 of 17 | **0 of 17** |
| Decisions correctly left open | 7 of 8 | 7 of 8 | 9 of 12 | 9 of 12 |
| New items found | 4 of 6 | 4 of 6 | 4 of 7 | 5 of 7 |
| Deferred items shown as later | 1 of 8 | **8 of 8** | 6 of 7 | **7 of 7** |
| Dropped / edits lost / grounding failures | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

The one G1 phrase still counted is "International US shipping we will do in phase 2": a firm deferral, shown as a
Confirmed item **under Later**, never in the launch scope. The author listed it as must-not-confirm; the scorer is
literal, so it stays in the count. Tentative later wording ("we can look at next season", "we can revisit articles
in Q2", "dekhenge") is now Unclear and Later.

### Improvement 2 — launch scope vs later phases

| Gemini set L | G1 first run | G1 after | G2 first run | G2 after |
|---|---:|---:|---:|---:|
| Launch requirements missed | 14 of 28 | **5 of 28** | 9 of 22 | **0 of 22** |
| Later items shown as launch scope | 0 of 16 | 0 of 16 | 1 of 14 | 1 of 14 |
| Tentative / trap phrases confirmed | 1 of 10 | 1 of 10 | 2 of 17 | **0 of 17** |
| Unsupported launch confirmations | 1 | 1 | 3 | **1** |
| Later items shown in a Later list | 9 of 16 | 9 of 16 | 5 of 14 | 5 of 14 |
| Exclusions missed | 2 of 11 | 2 of 11 | 4 of 7 | 3 of 7 |
| Grounding failures | 0 | 0 | 0 | 0 |

### Improvement 3 — implied conflicts, routing and noise

| Gemini set A | G1 first run (rules / + AI) | G1 after (rules / + AI) | G2 first run (rules / + AI) | G2 after (rules / + AI) |
|---|---:|---:|---:|---:|
| Implied conflicts caught (both sides), of 6 | 3 / 4 | **6 / 6** | 2 / 2 | **6 / 6** |
| False alarms on the 4 clean cases | 1 / 2 | **0 / 0** | 0 / 0 | 0 / 0 |
| AI findings on clean cases (noise; Round 2 = 1) | — / 2 | — / **1** | — / 1 | — / 1 |
| Routing right / wrong / nowhere | 4 / 5 / 1 | 8 / 2 / 0 | 9 / 2 / 1 | 11 / 1 / 0 |
| Grounding failures | 0 | 0 | 0 | 0 |

AI noise on clean cases is now equal to Round 2 on both sets (1 vs 1), not lower. I3.d ("less noise than Round 2")
is therefore still **not met**; it is met only as "no more noise than Round 2".

### What is still weak (read from the output, not only the totals)

- I1: 12 of 41 expected resolutions are still missed (7) or filed under the wrong decision (5) (for example "Checkout test
  simple hai — we will place two dummy orders…" stays Unclear instead of answering acceptance; "#2 and #3 yes,
  locked" resolves budget but not the page list).
- I2: 5 of 50 launch requirements missed; 5 of 18 exclusions missed ("strictly no X on the website" and "do not list
  third-party bakery products" style wording still slips on some objects).
- I3: routing still files 3 of 22 sentences under the wrong decision.
- Regression check on the in-house sets at `6a6b370`: dev A 5 of 5, A2 11 of 12 (same as before L10), dev R 14 of 14,
  3,000 fuzzed merges with 0 faults, 1,185 tests, perf worst case 1.6 s.
