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

Fixes (11 Dec, L7 polish; each has a regression test in new wording, not an A2 sentence —
`src/engine/__tests__/dependencies.test.ts` "Round 3 L7 patterns" and `src/engine/__tests__/r3-l7-patterns.test.ts`;
both new extract.ts tests fail on the code before the fix):
- Three rules for the kinds the table did not have: `offline-live` (live feed vs runs with the internet off),
  `heavy-media` (HD background video vs slow/2G connections), `sync-without-server` (continue on another device vs
  nothing stored on our servers). Table: 17 → 20 rules.
- Wording widened in `accounts`, `booking-calendar`, `self-editing`, `analytics-cookies`, `online-payments`,
  `second-language`, `third-party-script` ("must not load anything from outside companies", "every script, font and
  image should come from our own server"); `map-address` tightened to the client's own address and location.
- The ruling-out quote: an explicit negation (or the rule's own strong wording, e.g. a named 2G/3G speed) is quoted
  before a description, and a ruling-out said twice in one sentence is quoted whole.
- NLI off for `map-address` (it raised both clean-map false alarms; the rules catch the real ones).
- Negation scope: a place named after a preposition ("…writing anything directly on our website") is where the
  ruled-out thing would happen, not what is ruled out; "Hold off on booking" keeps its negation (A2-17, A2-10).
- An exclusion qualified by how it would be built ("custom", "bespoke", "home-made", "in-house", "our own") keeps the
  client's words ("Custom booking engine") and no longer conflicts with the embedded tool (A2-18).

| Metric (after fixes, `node gates/finals/check-all.mjs --ai`) | R3 rules | R3 rules + AI (warm) | R3 rules + AI (compact, phones) |
|---|---:|---:|---:|
| Implied conflicts caught (both sides quoted), of 12 | 11 | 11 | 11 |
| …one side quoted | 1 | 1 | 1 |
| False alarms on the 8 clean cases | 0 | 0 | 0 |
| Must-not-flag phrases inside a conflict/tension, of 32 | 0 | 0 | 0 |
| AI findings added on clean cases (noise) | — | 4 | 4 |
| AI findings with no decision (uncategorised) | — | 0 | 0 |
| Routing phrases right / wrong / nowhere, of 20 | 13 / 4 / 3 | 13 / 4 / 3 | 13 / 4 / 3 |
| Grounding failures | 0 | 0 | 0 |

Unchanged elsewhere: dev set A 5/5 caught, 0 false alarms, 0 noise (rules, warm, compact); the 65-request sweep still
raises exactly the 5 true dev conflicts; set R dev 14/14 resolved, 0 wrongly confirmed; fuzz 3,000 merges, 0 faults;
`npm run verify` 58 files, 1,002 tests.

Still weak (read from the output):
- A2-08 is caught on one side only: the engine quotes "read only Kannada" (who the readers are) where the label wants
  "must be readable by them comfortably". Accepted: the quoted clause is the stronger evidence.
- The 4 AI findings on clean cases are review prompts, not conflicts: "Need by Akshaya Tritiya" (a correct deadline the
  rules did not know as a festival date), a correct "patients writing anything on our website" exclusion the rules
  leave unstated, a conditional "If I want to change a price or add an album" filed under deliverable, and a whole
  deliverable sentence filed under assets. The noise count equals Round 2's (4), so I3.d holds at "no more than
  Round 2" — not better.
- Routing is unchanged at 13 / 4 / 3: the three phrases filed nowhere and four filed wrong are the next work.

### Noise fix, 11 Dec ~14:10 IST (still no longer unseen)

Two of the four clean-case AI findings were rules gaps, now closed at the pattern level (tests in
`src/engine/__tests__/r3-l7-patterns.test.ts`): festival deadlines the list did not know (Akshaya Tritiya, Dhanteras,
Vishu, Gurpurab, Guru Nanak Jayanti and 12 more) and "Need by <date>" with no subject; and visitors posting on the
site ("I do not want patients writing anything directly on our website" → exclusion "Visitor posts and comments").
A2 AI findings on clean cases: **2** (warm and compact) against Round 2's 4; conflicts, false alarms, routing and
grounding unchanged. The two left are routing noise: a deliverable sentence filed under assets and a conditional
("If I want to change a price or add an album") filed under deliverable.
