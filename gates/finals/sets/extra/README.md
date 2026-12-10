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
