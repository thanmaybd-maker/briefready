# Gates: L8 — reply merge quality from the cross-model read-back (Improvement 1)
Scope: `src/engine/reply.ts`, `src/engine/reply-read.ts` and a new test file `src/engine/__tests__/reply-l8.test.ts` only.
Worktree `/home/claude/br-reply`, branch `reply-l8`. Never open `gates/finals/sets/heldout/` or `gates/finals/sets/gemini/`.
Never push. Commit on `reply-l8` with explicit paths (no `git add -A`). No `.test()` on a `/g` regex. Spans must stay exact
(`text.slice(start,end) === span.text`, CRLF included). Every pattern gets a failing test FIRST (watch it fail), then the fix.
Examples below are illustrations of patterns; write your own new wording in tests too, and never special-case a sentence.

- [x] G1: A later cue keeps a reply item out of launch scope, also when hedged (then: later + unclear, never confirmed).
  Cues to add: Hinglish "baad mein / baad me / agle saal / agle mahine"; "next season", "next <festival>" (next Pongal,
  next Diwali), "in Q2/Q3/Q4" when it is a time ("revisit in Q2"), "revisit", "we can look at … later/next …", "after
  (the) <season/festival/monsoon/exams>"; a NEW item said with a later cue ("Export shipping we will do in phase 2")
  becomes a deferred addition (phase later), not a confirmed launch item.
  e.g. "Gujarati version baad mein dekhenge" → later/unclear; "Loyalty card we can look at next season" → later.
  EVIDENCE: reply-l8.test.ts G1 block passes: Hinglish baad mein/agle saal, next Pongal, in Q2, revisit, 'look at ... next season', after the monsoon, hedged cue stays unclear+phase later, new-item 'Export shipping we will do in phase 2' becomes deferred add. (reply-l8.test.ts: 82 passed)
- [x] G2: Doubt is local. A hedge (TENTATIVE) in ANOTHER clause of the sentence doubts this clause only when that other
  clause carries no answer of its own ("15 Jan, I guess", "40k, not final"). "Keep it English only for now, Kannada
  maybe next Ugadi" → English only is applied; Kannada is later/unclear. Questions, conditions, "could", two options and
  someone else's idea still doubt the whole sentence (keep reply-critic.test.ts green).
  EVIDENCE: G2 block passes: 'Keep it English only for now, Kannada maybe next Ugadi' applies English, Kannada later/unclear; '15 Jan, I guess' and '40k, not final' doubt their own clause; question/condition/could/two options/someone else's idea still doubt whole sentence (reply-critic.test.ts green). (reply-l8.test.ts: 82 passed)
- [x] G3: Undecided wording is never confirmed: "let's discuss (that) next week", "hmm let's see", "I will tell you after
  asking X", Hinglish "pooch ke bataunga/bataungi/batayenge", "soch ke bataunga", "dekhte hain", "confirm karke batata
  hoon"; work in progress: "still sketching / still working on / still being designed / not ready yet / pending" (the
  decision stays open). e.g. "Logo, my designer is still working on it" → assets stays open.
  EVIDENCE: G3 block passes: 'let's discuss next week', 'hmm let's see', 'I will tell you after asking X', pooch ke bataunga, soch ke bataungi, dekhte hain, confirm karke batata hoon, still working on / not ready yet / pending never confirmed. (reply-l8.test.ts: 82 passed)
- [x] G4: Picks by order among options the SENT QUESTION offered: "the second date", "go with the first one", "first
  wala option", "pehla wala", "dusra/doosra wala", "option 2", "the later one" resolve to that option's value taken from
  the question text ("Should we launch on 3 March or 17 March?" + "the second date" → deadline 17 March; "Razorpay or
  PayU?" + "first wala theek hai" → integrations Razorpay). Parenthetical labels like "(first option)" are not values.
  Today the date pick only knows dates the request left open (pickDate); extend it to the question's options.
  EVIDENCE: G4 block passes: 'the second date' + 'launch on 3 March or 17 March' -> deadline 17 March; Razorpay-or-PayU 'first wala' -> Razorpay; pehla/dusra wala, option 2, the later one; '(first option)' never a value; request-held dates still resolve (reply-quality G3 green). (reply-l8.test.ts: 82 passed)
- [x] G5: One line answering several numbered questions: "#2 and #3 yes, locked", "2 & 3 done", "Yes to 1 and 3",
  "Q2, Q3 confirmed" → a yes to each named question (value from each question, as the single bare-yes path does).
  "Regarding Q3, 10 March works" / "For Q2: …" bind to question 3 / 2 and are never read as a calendar quarter.
  EVIDENCE: G5 block passes: '#2 and #3 yes, locked', '2 & 3 done', 'Yes to 1 and 3', 'Q2, Q3 confirmed' give a yes per question; 'Regarding Q3, 10 March works' / 'For Q2:' bind to the question, never a quarter. (reply-l8.test.ts: 82 passed)
- [x] G6: An explicit request to add something is an addition even when no lexicon entry knows the thing: verbs
  add / include / put / pull / show / display / embed / place + an object phrase ("put a sticky call bar at the
  bottom", "pull our Instagram feed into the footer", "include a GST invoice download after each order",
  "add a pickup-and-drop checkbox to the booking form"). The value is the object phrase (trimmed, ≤ 9 words); hedges,
  conditions and attribution still make it unclear.
  EVIDENCE: G6 block passes: put/pull/include/add/show/embed/place + object phrase become adds (<=9 words) with no lexicon entry; hedge, condition and attribution make them unclear. (reply-l8.test.ts: 82 passed)
- [x] G7: The decision a question is about wins when the reply answers it in its own words: question words → decision.
  acceptance: test, check, sign off, approve the site, speed, load, devices, phones; content: who writes, copy, text,
  language (checked BEFORE pages); integrations: gateway, connect, integrate, CRM, payment provider (an "approved" in
  the answer does not make it acceptance). A reply about speed in its own words ("must open in 3 seconds on 4G",
  Hinglish "3 second mein khulni chahiye") is acceptance even with no question.
  EVIDENCE: G7 block passes: acceptance (test/check/sign off/speed/load/devices/phones), content (who writes/copy/language before pages), integrations (gateway/CRM/payment provider); speed reply with no question is acceptance. (reply-l8.test.ts: 82 passed)
- [x] G8: Money in words in replies: "thirty thousand rupees", "twenty five thousand", "1.5 lakh"; a self-correction
  in one sentence ("25k — no wait, actually 30k, that is final") resolves to the LAST amount, confirmed (not two options).
  EVIDENCE: G8 block passes: 'thirty thousand rupees', 'twenty five thousand', '1.5 lakh' read as budget; '25k - no wait, actually 30k, that is final' resolves to the last amount, confirmed, exactly one accepted budget change. (reply-l8.test.ts: 82 passed)

Checks (all must pass, paste the deciding lines as evidence under each gate):
  CHECK: cd /home/claude/br-reply && npx vitest run src/engine/__tests__/reply-l8.test.ts src/engine/__tests__/reply.test.ts src/engine/__tests__/reply-quality.test.ts src/engine/__tests__/reply-critic.test.ts src/engine/__tests__/reply-edits.property.test.ts
  EXPECT: 0 failed
  CHECK: cd /home/claude/br-reply && node gates/finals/score-replies.mjs gates/finals/sets/dev/set-R.json
  EXPECT: "resolvedRight":14 … "wronglyConfirmed":0 … "editsLost":0 … "groundingFailures":0
  CHECK: cd /home/claude/br-reply && node gates/finals/fuzz-merge.mjs --n 10000 --seed 7
  EXPECT: invariant faults: 0
  CHECK: cd /home/claude/br-reply && npm run verify
  EXPECT: 0 failed, static check 0 violations

EVIDENCE (checks, run on branch reply-l8):
  CHECK 1: Test Files  5 passed (5) / Tests  187 passed ... plus reply-l8 now 82 tests (0 failed)
  CHECK 2: {"resolvedRight":14,"resolvedWrongKey":0,"mustNotConfirm":3,"wronglyConfirmed":0,"expectedNew":3,"newFound":3,"expectedLater":2,"laterFound":2,"dropped":0,"editsLost":0,"duplicateMissed":0,"groundingFailures":0}
  CHECK 3: merges: 10000  invariant faults: 0
  CHECK 4: npm run verify exit 0; Test Files 62 passed (62), Tests 1119 passed (1119); Static check passed (79 source files checked, 0 violations).
