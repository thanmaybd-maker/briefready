# Extra blind set L2 (written 10 Dec 2026, 12:08 IST)

A second launch/later set, written after the Round 3 launch-vs-later engine (`8be4ccb`) landed. It looks for failure patterns that set L's dev half does not show. It is a **dev set**: it may be read and used to find patterns, so it supports no generalisation claim beyond its own first run below.

## How it was written

- A code-blind agent (a smaller Claude model) wrote it.
- The agent received only the product promise and a list of categories: sequences in both orders, contrast inside a sentence, scope-carrying headings, hedged later, exclusions, and the "later" traps (deadline, content timing, product behaviour, references, past events).
- It had no access to the repository.
- Every phrase was checked as an exact substring before scoring. Seal: `sha256sum -c SEALS.sha256`.
- Disclosure: the category list named "eventually we want Y but first X". That is a pattern Claude had just found failing by hand (fixed in `4b02fe2`).

## First run (12 cases, totals; `node gates/finals/score-phase.mjs gates/finals/sets/extra/set-L2.json --totals --compare d8330d8`)

| Metric | Round 2 `d8330d8` | Round 3 `8be4ccb` | + contrast fix (cherry-picked onto `finals-engine`) |
|---|---:|---:|---:|
| Launch items missed | 10/32 | 5/32 | 5/32 |
| Later items shown as launch | 6/15 | 1/15 | 1/15 |
| Later items found | 0/15 | 15/15 | 15/15 |
| Must-not-confirm phrases confirmed | 2/34 | 5/34 | 5/34 |
| Exclusions missed | 2/15 | 2/15 | 2/15 |
| Phrases not quoted anywhere | 12 | 3 | 4 |
| Grounding failures | 0 | 0 | 0 |

## Labelling caveat on "must-not-confirm"

The writer was told that product-behaviour "later" phrases must not be confirmed as scope items. Read case by case, the five Round 3 confirmations are:

- **Three product features the engine confirms, arguably correctly:**
  - "Parents can pay later in cash at the centre"
  - "Dealers can save a product for later in a quote list"
  - "Memberships and subscriptions", from "freeze membership later"
- **One deadline confirmed as the deadline, which is correct:** "no later than 20 January".
- **One real false confirmation:** "Clients can edit their consultation request later, that is how the current form works". This describes the existing site and should be Unclear.

# Fresh blind reply set R3 (written 12 Dec 2026, 06:23 IST, inside the Round 3 window)

Measures Improvement 1 (merge the client's reply) on replies nobody tuned on: numbered answers, free text,
WhatsApp exports, Hinglish, misnumbered answers, vague agreement next to a real answer, scope changes, moves to
later, hedges, someone else's idea, corrections, quoted email, partial answers, mixed date and budget formats and
unusual businesses. 16 cases, 44 expected resolutions, 14 must-not-confirm phrases.

## How it was written

- A code-blind agent (a smaller Claude model) wrote it from the product promise and the case format alone. It was
  told not to open any file on the machine or search the web, and to report only the case count, its own
  substring check and the file's hash. It never saw the engine, the tests or the earlier sets.
- Claude checked the file without reading the cases: 16 cases, 64 phrases, 0 substring errors, unique ids, sha256
  `e644a50ec0d5f104938e1eb9004d99823aba68c6c003dd08885522efce398d80` (matches the agent's report and `SEALS.sha256`).

## First runs (each build scored once before anything was changed because of the set)

`node gates/finals/score-replies.mjs gates/finals/sets/extra/set-R3.json --totals`

| Build | Resolved right | Filed under another decision | Missed | Wrongly confirmed | Still open right | New scope found | Later found | Dropped | Grounding failures |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `0025756` (start of the window) | 29/44 | 6 | 9 | 1/14 | 45/46 | 2/3 | 3/3 | 0 | 0 |
| `65f0f9b` (Claude, 06:15) | 27/44 | 7 | 10 | 1/14 | 45/46 | 2/3 | 3/3 | 0 | 0 |
| `8f6032a` (Codex, 11:03) | 27/44 | 7 | 10 | 1/14 | 45/46 | 2/3 | 3/3 | 0 | 0 |
| `7698888` (after one fix, no longer unseen) | 29/44 | 6 | 9 | 1/14 | 45/46 | 2/3 | 3/3 | 0 | 0 |

What it shows, honestly:

- The window's stricter reply reading (a numbered line binds to its question only when it answers it, critic audit
  C6) cost two resolutions on this set, in one case: a client who answered the platform question under "1." and the
  domain question under "2.". The old reader filed those under the right decisions by accident while binding them to
  the wrong questions. Wrongly confirmed stayed at 1 of 14.
- After the first runs were recorded, one general fix (`7698888`: a misnumbered line is filed under the one open
  question it fits, and the card says so) brought the set back to 29/44. That number is no longer unseen.
- The inside-window gains for replies are safety cases (hostile numbered replies, vague agreement, Hinglish
  negation, letters read against what was shown) that this set touches only lightly; they are measured by the unit
  tests named in `docs/FEATURES.md`.
- Matching is literal, so the counts are an upper bound on misses.

# Fresh blind launch/later set L3 (written and first scored 12 Dec 2026, about 11:50 IST, inside the Round 3 window)

Measures Improvement 2 (launch scope vs later phases vs ruled out) on requests nobody tuned on: "Phase 1 / Phase 2"
headings (including "Phase-2"), sequences in both orders, contrast inside a sentence, Hinglish, WhatsApp exports,
"later" traps (deadlines, client tasks, names), hedged later items, "not for now" that is not an exclusion, long
lists with one later item, unusual businesses. 16 cases, 46 launch items, 25 later items, 16 exclusions, 27
must-not-confirm phrases.

## How it was written

- A code-blind agent (a smaller Claude model) wrote it from the product promise and the case format alone, with the
  same rules as R3 (no file access, no web, report only counts and the hash).
- Claude checked the file without reading the cases: 16 cases, 114 phrases, 0 substring errors, unique ids, sha256
  `93b3a2370ae968690f25915b2478d08c288e042bd4122d0b84c3fd7513b21353` (matches the agent's report and `SEALS.sha256`).

## First runs (each build scored once, before anything was changed because of the set)

`node gates/finals/score-phase.mjs gates/finals/sets/extra/set-L3.json --totals --compare d8330d8`

| Build | Launch items missed | Later items shown as launch | Later items found | Must-not-confirm shown as launch | Unsupported launch confirmations | Exclusions missed | Quoted nowhere | Grounding failures |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `d8330d8` (Round 2 submission) | 21/46 | 4/25 | 0/25 | 3/27 | 7 | 0/16 | 32 | 0 |
| `0025756` (start of the window) | 10/46 | 4/25 | 20/25 | 3/27 | 7 | 0/16 | 10 | 0 |
| `0c4c7ee` (12 Dec, 11:50) | 9/46 | 2/25 | 21/25 | 2/27 | 4 | 0/16 | 10 | 0 |

Inside the window, on requests nobody tuned on, unsupported launch confirmations fell from 7 to 4 and every other
headline number moved the right way or held. Against the Round 2 submission, missed launch items fell from 21 to 9
and later items found rose from 0 to 21. Matching is span overlap or literal, so the counts are an upper bound on
misses.

## After fixes (no longer unseen, so not an accuracy claim)

The failures were read after the first run was committed (`9730f4b`, 11:51 IST). Every fix is a pattern with its own
test in new wording (`src/engine/__tests__/phase-list-patterns.test.ts`), never a sentence from the set.

| Build | Launch items missed | Later items shown as launch | Later items found | Must-not-confirm shown as launch | Quoted nowhere | Grounding failures |
|---|---:|---:|---:|---:|---:|---:|
| after fixes (12 Dec) | 0/46 | 0/25 | 25/25 | 2/27 | 0 | 0 |

The two remaining must-not-confirm hits are by design and are counted, not hidden: "I will share price list
tomorrow" is confirmed as who supplies the content (the client), and "Launch is Saturday" is confirmed as the deadline
(the scorer counts any confirmed finding, not only scope items). Before the fix, the same handoff also confirmed a
"Price list" feature, and a Saturday written on a Saturday was dated that same day; both are fixed.

What the failures showed, and what was fixed:

- List labels the reader did not know: "Version 1:", "Version 1 (launch):", the Hinglish "hume chahiye:" and the
  verb-last "a, b aur c chahiye" (which also lost the first letters of "sirf" and became one item named after the list).
- The last item after "and" was dropped when the list did not repeat "a" or "the" ("an enquiry form and clinic timings").
- A bracketed "(next year)" in the middle of a list also moved the item before it to Later; "then X later" stayed in
  launch with "Then ... later" in its name.
- "only after we cross 100 orders" and "can come after Diwali" were not read as later; "Later" inside a business name
  ("Dinner Later") moved the Website itself to Later.
- "Baad mein, next year, X add karenge" and "X page can come after Diwali" lost their item.
- Shop and clinic hours ("clinic timings", "opening hours") were not an item at all.

The same later-reading fixes, and a second batch found by reading the spent Gemini sets (a "- Phase 2:" bullet carried
Phase 2 to the bullets after it; "Right now launch needs X" read as how things work today; a platform named only for a
later app was confirmed for launch), raised later items found from 9 to 14 of 16 (g1-L) and from 5 to 12 of 14 (g2-L),
and cut missed launch items on g1-L from 5 to 1 of 28 (`71ab079`, `89b1160`), then to 0 when a long last list item was kept (`665c127`, KF-47). On the spent set L2, later items found went from 15 to 14 of 15: the old build listed the
fragment "To 200 students" as a later item, which happened to overlap the expected phrase "once we grow to 200
students"; the whole phrase is now read as the condition, so the fragment is gone.

