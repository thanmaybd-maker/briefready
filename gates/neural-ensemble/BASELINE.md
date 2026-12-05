# Set 3 baseline: rules engine only

Run 5 Dec 2026, about 23:40 IST, by Claude on the engine as staged from Thanmay's folder (engine files dated 5 Dec, before any AI layer). Same scorer as `gates/engine-repair/score-unseen.mjs` (literal phrase matching, so "lost" is an upper bound). No rule was changed after this run.

| Set 3, 12 requests | Result |
|---|---|
| Mandatory facts lost | 22 of 38 |
| Must-not phrases wrongly confirmed | 1 of 16 (1 of 17 before cases 1 and 2 were replaced at 23:35) |
| Exclusions missed | 7 of 9 |
| Mandatory facts not quoted anywhere | 15 of 38 |
| Grounding failures | 0 |

This is the bar the AI layer has to beat on its final run, with 0 new wrong confirmations. Only totals were printed; per-case output was not read, so the set stays usable.
