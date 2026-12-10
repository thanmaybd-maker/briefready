# Gates: L3b — reply-merge quality and request date doubt (Improvement 1 polish)

Scope: four reading gaps found by probing the reply engine on 11 Dec, fixed at the pattern level with regression tests.
Files this leaf may change: src/engine/reply.ts, src/engine/reply-read.ts, src/engine/extract.ts, src/engine/interpret.ts,
src/engine/__tests__/reply.test.ts, src/engine/__tests__/reply-quality.test.ts (new). Nothing else. No git commands.
Never open gates/finals/sets/heldout/ (sealed). Commands run from /home/claude/briefready.

- [x] G1: "Yes to reviews, no to the newsletter" gives two changes: an answer valued "Reviews" (not "To reviews") bound to the sent reviews question, and an exclusion "Newsletter" bound to the newsletter question. Same for "yes for X", "no for Y".
  CHECK: npx vitest run src/engine/__tests__/reply-quality.test.ts -t "yes to"
  EXPECT: / passed/ and no / failed/
  EVIDENCE: `vitest -t "yes to"` -> "Tests  13 passed | 38 skipped (51)", no failed. "Yes to reviews, no to the newsletter" -> answers features "Reviews" q=sent-1; removes exclusions "Newsletter" q=sent-2 (also yes/no for, CRLF, numbered, chat prefix, emoji, curly quotes, upper case).

- [x] G2: "Phase 1: order form. Phase 2: online payments" in a reply: the Phase 1 item is a launch item without the "Phase 1:" label (restates when the request already has it); the Phase 2 item is a 'defers' change with after.phase 'later' valued "Online payments".
  CHECK: npx vitest run src/engine/__tests__/reply-quality.test.ts -t "phase"
  EXPECT: / passed/ and no / failed/
  EVIDENCE: `vitest -t "phase"` -> "Tests  9 passed | 42 skipped (51)", no failed. Probe: restates features "Order form" (label dropped); defers features "Online payments" after.phase "later" label confirmed.

- [x] G3: a reply that picks one of two request dates by reference resolves the conflict: "go with the event date", "the later date", "the second one" pick the date whose clause names that event or order; "the earlier/first date" the other; the change is 'resolves', quotes the reply and carries the chosen ISO date; an unclear reference ("the other one" with three dates) stays 'unclear'.
  CHECK: npx vitest run src/engine/__tests__/reply-quality.test.ts -t "reference"
  EXPECT: / passed/ and no / failed/
  EVIDENCE: `vitest -t "reference"` -> "Tests  18 passed | 33 skipped (51)", no failed. "event date"/"later date"/"second one" -> resolves 2027-11-15; "earlier"/"first date" -> 2027-11-01; "the other one" with three dates -> unclear, defaultAccept false.

- [x] G4: the request "We want it live for Diwali on 1 November, though my brother says the launch event is on 15 November so I am not sure which." never confirms a deadline: both dates are quoted by an Unclear deadline finding (conflict or alternative) and the client question asks which date is real. "The launch party is on 9 April" alone (no doubt) keeps its Round 2 reading.
  CHECK: npx vitest run src/engine/__tests__/reply-quality.test.ts -t "not sure which"
  EXPECT: / passed/ and no / failed/
  EVIDENCE: `vitest -t "not sure which"` -> "Tests  11 passed | 40 skipped (51)", no failed. BAKERY deadline = one conflict, unclear, "on 1 November or on 15 November"; question "...Which date is the real deadline?"; "The launch party is on 9 April." still missing.

- [x] G5: no regressions anywhere
  CHECK: npm run verify && node gates/finals/score-replies.mjs gates/finals/sets/dev/set-R.json && node gates/finals/fuzz-merge.mjs --n 10000 --seed 7
  EXPECT: verify exit 0 with /Tests\s+\d+ passed/; set R dev "resolvedRight":14,"wronglyConfirmed":0,"dropped":0,"editsLost":0,"groundingFailures":0; "invariant faults: 0"
  EVIDENCE: npm run verify exit 0, "Tests  976 passed (976)", static 0 violations, build ok; set R dev {"resolvedRight":14,"wronglyConfirmed":0,"dropped":0,"editsLost":0,"groundingFailures":0}; fuzz "merges: 10000  invariant faults: 0" seed 7.
