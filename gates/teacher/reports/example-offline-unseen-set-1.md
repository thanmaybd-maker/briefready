# Teacher loop report, 2026-12-06T13-35-26

Source: existing set `gates/engine-repair/unseen-set-1.json` (scored offline, no Gemini call).

These labels are test material, not ground truth. For each disagreement below, a person decides:

- **Rule wrong**: write a pattern-level fix with a paraphrase test and a counterexample. Never special-case the sentence.
- **Label wrong**: tick it and move on. The set stays as written so the next run is comparable.
- **Unsure**: leave it open and ask someone else.

Nothing here trains a model. Gemini output is only test input for a deterministic rules engine.

## Totals

```json
{"cases":6,"mustConfirm":26,"lost":2,"mustNotConfirm":11,"wronglyConfirmed":0,"mustExclude":6,"notExcluded":0,"notQuotedAnywhere":1,"groundingFailures":0}
```

Literal matching makes "lost" an upper bound: a correct but normalised value counts as lost.

## Disagreements

### U5

> [10:02] Anita (Owner, Zest Fitness): Hi, we need a printed brochure for our gym. [10:03] Anita: A5 size, 8 pages, with the class timetable and trainer photos. Our current one is 4 pages, just so you know. [10:04] Freelancer: Sure. Any colour preferences? [10:05] Anita: Not sure yet, maybe black and orange? Let me ask Karan. [10:06] Anita: Karan will send trainer photos by 10 Jan. [10:07] Anita: No membership prices in it please, they change every month. [10:08] Anita: Should we do a poster later? Will think. [10:09] Anita: I'll sign off the final PDF only after Karan checks the timetable.

- [ ] Rules did not confirm: "A5 size, 8 pages"  — verdict: rule wrong / label wrong / unsure
- [ ] Rules did not confirm: "class timetable"  — verdict: rule wrong / label wrong / unsure

<details><summary>What the rules found</summary>

- confirmed item · deliverable · Brochure ← “brochure”
- confirmed item · features · A5 size ← “A5 size”
- confirmed item · pages · 8 pages ← “8 pages”
- confirmed item · features · Class schedule or timetable ← “class timetable”
- unclear hedge · features · Black and orange ← “Not sure yet, maybe black and orange”
- confirmed item · assets · Karan will send trainer photos by 10 Jan ← “Karan will send trainer photos by 10 Jan”
- confirmed exclusion · exclusions · Membership prices ← “membership prices”
- unclear hedge · features · Poster ← “Should we do a poster later”
- confirmed item · acceptance · I'll sign off the final PDF only after Karan checks the timetable ← “I'll sign off the final PDF only after Karan checks the timetable”
- confirmed item · features · PDF only ← “PDF only”

</details>
