# Blind set A2 — implied conflicts, clean near-misses and routing (Improvement 3)

Written 11 Dec 2026 ~04:10 IST by a code-blind subagent (Sonnet) that saw only the product promise: 24 cases
(12 implied conflicts, 8 clean near-misses, 4 routing) across 20+ Indian client domains; every labelled phrase checked
as a substring, sealed in `gates/finals/sets/extra/SEALS.sha256` (`a5d66aa3…`). Scorer: `gates/finals/score-ai.mjs`
(literal phrase location + span overlap, so misses are an upper bound).

## First run — before any change made with this set in view

Round 2 = `d8330d8` (worktree, scorer copied in). Round 3 = `6cddd93` (17-rule table + dependency NLI + routing change).

| Metric | R2 rules | R2 rules + AI | R3 rules | R3 rules + AI (warm) | R3 rules + AI (compact, phones) |
|---|---:|---:|---:|---:|---:|
| Implied conflicts caught (both sides quoted), of 12 | 0 | 0 | 1 | 3 | 3 |
| …one side quoted | 1 | 1 | 1 | 2 | 2 |
| Conflict/tension findings on the 8 clean cases (false alarms) | 2 | 2 | 2 | 3 | 3 |
| Must-not-flag phrases inside a conflict/tension, of 32 | 3 | 3 | 3 | 5 | 5 |
| AI findings added on clean cases (noise) | — | 4 | — | 5 | 5 |
| AI findings with no decision (uncategorised) | — | 7 | — | 0 | 0 |
| Routing phrases right / wrong / nowhere, of 20 | 13 / 4 / 3 | 13 / 4 / 3 | 13 / 4 / 3 | 13 / 4 / 3 | 13 / 4 / 3 |
| Grounding failures | 0 | 0 | 0 | 0 | 0 |

Reading the output (not just totals):
- Caught: A2-05 (Google Map embed + "must not load anything from outside companies"), A2-09 (WhatsApp button + "don't
  publish our number"), A2-10 (map with office location + "do not want my home address").
- Missed by wording the table did not know: A2-01 "see their own test scores" + "Do not ask students or parents to
  register"; A2-02 slot picking + "I am not paying for any software"; A2-04 "change the pooja and festival timings
  himself" + "no admin panel, no database"; A2-06 "track the same visitor across days" + "no cookies of any sort";
  A2-07 "pay on the site itself by UPI or card" + "strictly cash on delivery"; A2-08 parents who "read only Kannada" +
  "English only".
- Missed because no rule exists for the kind: A2-03 live Instagram feed + kiosk that runs with the internet off;
  A2-11 full-screen HD video + "open quickly on a 2G connection"; A2-12 notes continued on another device + nothing
  "stored on our servers".
- False alarms: A2-20 (new, Round 3 map rule: a map of plot locations is not the private office address); A2-17
  "Website" and A2-18 "Booking and appointments" (both already in Round 2: a negation read too widely, and an excluded
  *custom* booking engine treated as excluding the embedded booking tool).
- Noise: the one AI finding Round 3 adds on clean cases is the A2-20 map tension above; the other four are Round 2's.

## After fixes — no longer unseen

Pattern-level fixes made with this set in view are scored below; these numbers are NOT a generalisation claim.
