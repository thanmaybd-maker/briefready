# QA judge pass, 13 Dec 2026

Claude ran a defensive product QA pass on BriefReady after Astra's Node 22 fix (`5c97ab7`). Every input was synthetic. No third-party system was probed. What this pass checked:

- conflicting briefs
- unusual wording
- launch against later scope
- client replies
- exact source quotes
- manual-edit preservation
- export
- AI failure

Every confirmed bug was fixed in `src/engine` with a test that failed first. The fixes are commits `2dd298c`, `f34afca`, `fd0db40`, `67c442d` and `306a188`, pushed to `main` and `finals`.

## How it was checked

- **Three new synthetic sets**, written before any fix:
  - [set-QL.json](set-QL.json): 12 launch, later and exclusion briefs.
  - [set-QR.json](set-QR.json): 6 client replies.
  - [set-QA.json](set-QA.json): 6 conflict and clean requests.

  They were scored with the existing scorers: `gates/finals/score-phase.mjs`, `score-replies.mjs` and `score-ai.mjs`.

  **These sets are now development sets.** The fixes were tuned on them, so their after-numbers are not an accuracy claim. The regression check is the older sets in the next point.

- **Regression check, after every batch.** Every older set was scored again:
  - every `check-all.mjs` floor;
  - L2, L3, g1-L and g2-L;
  - R, R3, g1-R and g2-R;
  - A3 to A8, g1-A and g2-A.

  All are identical to `5c97ab7` (A8's 4 false alarms are older than this pass; see below).
- **Exact quotes.** Every set reports 0 grounding failures and 0 confirmed items quoted nowhere. Every engine test also checks that each span equals the source text at its offsets.
- **Manual edits, export and AI failure.** These are covered by the existing suites, which were run again on the final build:
  - Manual edits: `score-replies.mjs` reports 0 lost edits on every reply set.
  - Export: `src/engine/__tests__/sent-exports.test.ts` covers the SPEC.md and review-pack exports.
  - AI failure: the Playwright journeys block the AI host and require the rules result to finish (`e2e/editor-calm.spec.ts`, `e2e/editor-flow-custom.spec.ts`, `e2e/guided-review.spec.ts`, `e2e/hostile.spec.ts`).
- **The CI runtime.** GitHub runs Node 22, so the CI steps were also run by hand under Node 22.24.0:
  - both `tsc` checks;
  - `check-static`;
  - `vitest` with real models skipped;
  - `vite build`.

  This is how defect D14 below was found.

## Counts

| | `5c97ab7` (before) | `306a188` (after) |
|---|---|---|
| Vitest, Node 24 `npm run verify` | 2,136 passed | 2,175 passed |
| Vitest, Node 22 (CI steps) | 2,129 passed, 7 skipped | 2,168 passed, 7 skipped |
| Playwright (desktop and mobile) | 225 passed, 31 skipped | 225 passed, 31 skipped |
| set-QL: launch items missed | 4 of 23 | 0 |
| set-QL: later items shown as launch | 3 of 10 | 0 |
| set-QL: later items found | 3 of 10 | 8 of 10 |
| set-QL: confirmed but should not be | 1 of 9 | 0 |
| set-QL: confirmed with no supporting quote | 4 | 0 |
| set-QL: exclusions missed | 3 of 8 | 0 |
| set-QL: confirmed items quoted nowhere | 6 | 0 |
| set-QR: replies resolved right | 5 of 6 | 6 of 6 |
| set-QR: wrongly confirmed | 0 | 0 |
| set-QA: false alarms on clean requests | 1 | 0 |
| set-QA: must-not-flag phrases flagged | 2 of 6 | 0 |
| set-QA: conflicts caught | 2 of 3 | 2 of 3, plus 1 half (one quote) |

## Defects found and fixed

Each fix has at least one test that failed on the code before it. The tests are in `src/engine/__tests__/qa-judge-patterns.test.ts` (30 tests) and `src/engine/__tests__/qa-judge-replies.test.ts` (9 tests).

| id | Severity | Expected | Actual before | Cause | Fix | Commit |
|---|---|---|---|---|---|---|
| D1 | High | A markdown table row that answers "No" for Admin login is an exclusion | Admin login was confirmed for launch | Table pipes were not read as a label and its answer | `foldTableAnswers` in `segment.ts` turns an answer cell into `label: answer`, character for character | `2dd298c` |
| D2 | Medium | MoSCoW "Won't have" and "Could have" headings without a colon steer the bullets under them | The bullets were read as launch items | The heading patterns needed a colon; `**Won't have**` was read as a bullet | Heading patterns in `scope.ts` | `2dd298c` |
| D3 | Medium | "After we go live, add a members area." and "Once the site is live we want a blog." mean Later | Read as launch | Missing later cues | `LATER_CUES` in `scope.ts` | `2dd298c` |
| D4 | Medium | "PHOTO GALLERY LATER ON." in an all-caps brief is Later | Kept at launch | The trap for names like "Dinner Later" also caught all-caps "LATER" | The name trap now applies to title case only | `2dd298c` |
| D5 | High | "Change of plan: a simple site ... is enough" above a quoted earlier email ("> We want an online store with a cart and a blog.") does not confirm the store | Store, cart and blog were confirmed | Only replies blanked quoted history | `holdQuotedHistory` in `analyze.ts` keeps such items Unclear, with the reason shown | `2dd298c` |
| D6 | High | Requirements no lexicon entry knows ("volunteer rostering", "seat selection", Scope bullets) are read | Missed | The list reader only took known items or comma lists | Line-led lists and single objects in `list-items.ts`, with filters for outcomes, people and material ("we need more customers" and "just need photos" stay out) | `f34afca` |
| D7 | Medium | "home delivery baad mein karenge" is Later; "chahiye abhi" is launch | Missed | No Hinglish timing cues of that shape | `HINGLISH_LATER_RE` and a launch cue | `f34afca` |
| D8 | High | "Go live on 5 February ... In April we would like to add a video library." is a later addition | Raised a false two-deadlines conflict | A dated addition was read as a deadline | A later timing cue marks the date; it is not entered into the deadline conflict | `f34afca` |
| D9 | High | "Yes." to "Could we push the go-live to 24 April?" sets the deadline to 24 April | Left open | A yes to a question proposing one date had no value | `answerToQuestion` in `reply.ts` | `fd0db40` |
| D10 | Medium | "17 May works for us." answers "Can we move the launch to 17 May?" | Left open | "works for us" was not agreement filler | `TRAIL_FILLER_RE` and `onlyFiller` in `reply-read.ts` | `fd0db40` |
| D11 | High | "live by 12 March" against "our opening party is on 8 March and the site must be ready for the party" is a date conflict | No conflict | Event dates were dropped as non-deadlines even when the site must be ready for them | An event date tied to readiness is compared with the launch date | `67c442d` |
| D12 | Medium | "No login for guests. The owner will log in to change the menu." is not a conflict | False conflict | The audience of the exclusion was ignored | Public against team audience check in `extract.ts` | `67c442d` |
| D13 | High | "No member logins please. Members must sign in to book a court." is a conflict | No conflict | "Member logins" and "sign in" were not matched as one thing | Login concept match, only for an explicit ask outside the exclusion's clause. "without creating a login", "forced to sign up" and "No social login" stay clean | `67c442d` |
| D14 | High (CI) | The padded-paste test finishes under 3 s on Node 22 | 7.7 to 17 s on Node 22, once other tests had warmed the engine. Node 24 was fine, so the local `npm run verify` passed | Two lookbehinds with an unbounded `\s+` scanned back through 47,500 spaces: `start(ed\|ing) fresh` in `lexicon.ts` (older than this pass) and the "must have" pattern added by D6 | Both lookbehinds are bounded. Measured on Node 22 after the same warm-up: 7,845 ms down to 115 ms | `306a188` |

## Checked and not a defect

- **"No social login" beside "Members must sign in".** This stays clean: social login is a different thing from signing in.
- **A8's 4 false alarms and 7 broken must-not-flag phrases.** The counts are the same on `5c97ab7` and on every commit of this pass. They belong to KF-52 and were not introduced here.
- **"Our launch party is on 9 April." with no readiness wording.** This is not compared with the launch date; a guard test keeps it that way.

## Still open, ranked by impact

1. **Physical phone runs (KF-01).** Only Thanmay can do these.
2. **Hinglish chat pasted without timestamps.** *Closed in the final polish pass below.*
3. **set-QL: 2 of 10 later items, QL-01.** *Closed in the final polish pass below (`laterFound` 10 of 10).*
4. **A conflict that needs date arithmetic or dependencies (KF-52).** These are still caught only in the shapes the rules name.
5. **Ten older lookbehinds with an unbounded `\s+`.** *Closed in the final polish pass below (0 unbounded lookbehinds in `src/engine`).*
6. **A flaky 5 s timeout in `components.test.tsx`.** *Closed in the final polish pass below.*

## Final polish pass (13 Dec)

Closed all four remaining engineering items (#2, #3, #5, #6 above; `KF-60` marked fixed in `gates/finals/KNOWN_FAULTS.md`), guarded by `src/engine/__tests__/final-polish-patterns.test.ts` (7 of 8 failed before the fixes, 8 of 8 pass after):

- **Unpunctuated Hinglish chat lines (`src/engine/segment.ts`):** Added `HINGLISH_SENTENCE_END_RE` in `isSoftBreak` so lines ending in Hindi/Hinglish verbs stay separate lines without timestamps.
- **`v2:` / `Stretch goal for v2:` / `wishlist` (`src/engine/scope.ts`):** Narrowed conditional `wish-list` matching so product feature `wishlist` is not treated as a hedge, prevented bulleted `- wishlist` from acting as a heading, and prioritised non-conditional phase leads (`v2`) over conditional words (`Stretch goal`). `set-QL.json` now scores `10` of `10` `laterFound` (`0` missedLaunch, `0` laterInLaunch, `0` wronglyConfirmed, `0` groundingFailures).
- **Zero unbounded lookbehinds (`src/engine/extract.ts`, `src/engine/lexicon.ts`, `src/engine/scope.ts`):** Bounded all 10 remaining lookbehinds with finite quantifiers (`\s{1,4}`, `[ \t]{0,16}`, `[ \t]{0,4}`); enforced by test across `src/engine/*.ts`.
- **`src/ui/components.test.tsx` timeout flake:** Replaced slow character-by-character `user.type` on long request strings with `user.paste`.
- **Verified totals after final edits:** Node 24 `npm run verify` (`140` Vitest files / `2,183` tests passed, `0` failed; `tsc`; `check:static` `104` files / `0` violations; `4` preview-build contract tests; `vite build`), Node 22 CI (`v22.24.0`, `139` Vitest files passed / `1` skipped, `2,176` passed / `7` skipped; large-paste `form padding 48KB` `38ms`), `node gates/finals/check-all.mjs` (all floors passing), `npm run check:docs` (`14` docs, `551` references, `0` missing), and Playwright E2E (`225` passed, `31` skipped).

## Changed files

- `src/engine/segment.ts`
- `src/engine/scope.ts`
- `src/engine/analyze.ts`
- `src/engine/list-items.ts`
- `src/engine/extract.ts`
- `src/engine/reply.ts`
- `src/engine/reply-read.ts`
- `src/engine/lexicon.ts`
- `src/engine/__tests__/qa-judge-patterns.test.ts`
- `src/engine/__tests__/qa-judge-replies.test.ts`
- `src/engine/__tests__/final-polish-patterns.test.ts`
- `src/ui/components.test.tsx`
- `gates/qa-judge/set-QL.json`, `set-QR.json`, `set-QA.json`
- this report
